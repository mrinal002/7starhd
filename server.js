const express = require('express');
const path = require('path');
const { MongoClient } = require('mongodb');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3003;

// MongoDB connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const DB_NAME = 'moviesDB';
const COLLECTION_NAME = 'todaypkMovies';

let db;
let moviesCollection;

// Connect to MongoDB
async function connectToMongoDB() {
    try {
        const client = new MongoClient(MONGODB_URI);
        await client.connect();
        console.log('✅ Connected to MongoDB');
        db = client.db(DB_NAME);
        moviesCollection = db.collection(COLLECTION_NAME);
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
        process.exit(1);
    }
}

// Middleware
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
// Serve uploads directory at /uploads path
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Make helper functions available in all views
app.locals.generateMovieUrl = generateMovieUrl;
app.locals.createMovieSlug = createMovieSlug;
app.locals.generateLanguageUrl = generateLanguageUrl;
app.locals.generateStarringUrl = generateStarringUrl;

// Placeholder image route
app.get('/placeholder.jpg', (req, res) => {
    // Return a simple SVG placeholder
    const svg = `<svg width="400" height="600" xmlns="http://www.w3.org/2000/svg">
        <rect width="400" height="600" fill="#1f2937"/>
        <text x="50%" y="50%" font-family="Arial" font-size="24" fill="#9ca3af" text-anchor="middle" dominant-baseline="middle">No Image</text>
    </svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svg);
});

// Helper function to get all unique categories
async function getAllCategories() {
    try {
        const categories = await moviesCollection.distinct('category');
        const flattened = categories.flat().filter(Boolean);
        return [...new Set(flattened)].sort();
    } catch (error) {
        console.error('Error fetching categories:', error);
        return [];
    }
}

// Helper function to get all unique genres
async function getAllGenres() {
    try {
        const genres = await moviesCollection.distinct('genres');
        const flattened = genres.flat().filter(Boolean);
        return [...new Set(flattened)].sort();
    } catch (error) {
        console.error('Error fetching genres:', error);
        return [];
    }
}

// Helper function to get all unique languages
async function getAllLanguages() {
    try {
        const languages = await moviesCollection.distinct('language');
        const flattened = languages.flat().filter(Boolean);
        return [...new Set(flattened)].sort();
    } catch (error) {
        console.error('Error fetching languages:', error);
        return [];
    }
}

// Helper function to get all unique starring actors
async function getAllStarring() {
    try {
        const starring = await moviesCollection.distinct('starring');
        const flattened = starring.flat().filter(Boolean);
        return [...new Set(flattened)].sort();
    } catch (error) {
        console.error('Error fetching starring:', error);
        return [];
    }
}

// Helper function to normalize image URLs
function normalizeImageUrl(imageUrl) {
    if (!imageUrl) return null;
    
    // If it's already a full URL, return as is
    if (imageUrl.startsWith('https://') || imageUrl.startsWith('https://')) {
        return imageUrl;
    }
    
    // If it starts with /uploads, return as is
    if (imageUrl.startsWith('/uploads/')) {
        return imageUrl;
    }
    
    // If it starts with uploads (without slash), add the leading slash
    if (imageUrl.startsWith('uploads/')) {
        return '/' + imageUrl;
    }
    
    // Otherwise, assume it's in uploads directory
    return '/uploads/' + imageUrl;
}

// Helper function to create SEO-friendly URL slug from text
function createSlug(text) {
    if (!text) return '';
    
    return text
        .toString()
        .toLowerCase()
        .trim()
        // Replace parentheses and their contents with nothing, then clean up
        .replace(/\([^)]*\)/g, '') // Remove parentheses and their contents like "(Cleaned)"
        .replace(/[^\w\s-]/g, '') // Remove special characters
        .replace(/[\s_-]+/g, '-') // Replace spaces, underscores, multiple hyphens with single hyphen
        .replace(/^-+|-+$/g, ''); // Remove leading/trailing hyphens
}

// Helper function to create SEO-friendly URL slug from movie title (alias for backward compatibility)
function createMovieSlug(title) {
    return createSlug(title);
}

// Helper function to generate SEO-friendly movie URL
function generateMovieUrl(movie) {
    const movieId = movie.movie_ID || '';
    const slug = createMovieSlug(movie.title || 'movie');
    return `/movie/${movieId}-${slug}`;
}

// Helper function to generate SEO-friendly language URL
function generateLanguageUrl(language) {
    const slug = createSlug(language);
    return `/language/${slug}`;
}

// Helper function to generate SEO-friendly starring URL
function generateStarringUrl(starring) {
    const slug = createSlug(starring);
    return `/starring/${slug}`;
}

// Home route
app.get('/', async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = 24;
        const skip = (page - 1) * limit;

        // Get featured movies (latest movies)
        const featuredMovies = await moviesCollection
            .find({})
            .sort({ createdAt: -1 })
            .limit(12)
            .toArray();
        
        // Normalize image URLs
        featuredMovies.forEach(movie => {
            movie.imageUrl = normalizeImageUrl(movie.imageUrl);
        });

        // Get latest movies for pagination
        const totalMovies = await moviesCollection.countDocuments({});
        const movies = await moviesCollection
            .find({})
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
        
        // Normalize image URLs
        movies.forEach(movie => {
            movie.imageUrl = normalizeImageUrl(movie.imageUrl);
        });

        const totalPages = Math.ceil(totalMovies / limit);
        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const currentUrl = `${protocol}://${host}${req.originalUrl}`;

        res.render('index', {
            featuredMovies,
            movies,
            currentPage: page,
            totalPages,
            categories,
            genres,
            title: 'Home',
            seoTitle: 'TorrentFunk - Watch & Download Latest Movies in HD | Your Ultimate Movie Destination',
            seoDescription: 'Watch and download the latest movies in HD quality. Browse thousands of movies by category, genre, and language. Your ultimate destination for free movie streaming and downloads.',
            seoKeywords: 'movies, download movies, watch movies, HD movies, latest movies, movie streaming, free movies, movie downloads',
            ogType: 'website',
            ogUrl: currentUrl,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl
        });
    } catch (error) {
        console.error('Error in home route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Category route
app.get('/category/:categoryName', async (req, res) => {
    try {
        const categoryName = decodeURIComponent(req.params.categoryName);
        const page = parseInt(req.query.page) || 1;
        const limit = 24;
        const skip = (page - 1) * limit;

        const query = { category: { $in: [categoryName] } };
        const totalMovies = await moviesCollection.countDocuments(query);
        const movies = await moviesCollection
            .find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
        
        // Normalize image URLs
        movies.forEach(movie => {
            movie.imageUrl = normalizeImageUrl(movie.imageUrl);
        });

        const totalPages = Math.ceil(totalMovies / limit);
        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const currentUrl = `${protocol}://${host}${req.originalUrl}`;

        res.render('category', {
            categoryName,
            movies,
            currentPage: page,
            totalPages,
            categories,
            genres,
            title: categoryName,
            seoTitle: `${categoryName} Movies - Watch & Download | TorrentFunk`,
            seoDescription: `Browse and download ${categoryName} movies in HD quality. Watch the latest ${categoryName} movies online for free.`,
            seoKeywords: `${categoryName} movies, ${categoryName} movie download, watch ${categoryName} movies, ${categoryName} films, ${categoryName} movie streaming`,
            ogType: 'website',
            ogUrl: currentUrl,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl
        });
    } catch (error) {
        console.error('Error in category route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Search route
app.get('/search', async (req, res) => {
    try {
        const query = req.query.q || '';
        const page = parseInt(req.query.page) || 1;
        const limit = 24;
        const skip = (page - 1) * limit;

        let searchQuery = {};
        if (query) {
            searchQuery = {
                $or: [
                    { title: { $regex: query, $options: 'i' } },
                    { description: { $regex: query, $options: 'i' } },
                    { tags: { $in: [new RegExp(query, 'i')] } },
                    { genres: { $in: [new RegExp(query, 'i')] } }
                ]
            };
        }

        const totalMovies = await moviesCollection.countDocuments(searchQuery);
        const movies = await moviesCollection
            .find(searchQuery)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
        
        // Normalize image URLs
        movies.forEach(movie => {
            movie.imageUrl = normalizeImageUrl(movie.imageUrl);
        });

        const totalPages = Math.ceil(totalMovies / limit);
        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const currentUrl = `${protocol}://${host}${req.originalUrl}`;

        res.render('search', {
            searchQuery: query,
            movies,
            currentPage: page,
            totalPages,
            categories,
            genres,
            title: 'Search',
            seoTitle: query ? `Search Results for "${query}" - TorrentFunk` : 'Search Movies - TorrentFunk',
            seoDescription: query ? `Search results for "${query}". Find and watch movies matching your search query.` : 'Search for movies, genres, actors, and more. Find your favorite movies quickly.',
            seoKeywords: query ? `${query}, ${query} movies, search ${query}, ${query} download` : 'search movies, find movies, movie search, browse movies',
            ogType: 'website',
            ogUrl: currentUrl,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl
        });
    } catch (error) {
        console.error('Error in search route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Helper function to generate SEO title for movie (matches exact format from user)
function generateMovieSEOTitle(movie) {
    let seoTitle = movie.title || '';
    
    // Add languages with format: " - Language1 - Language2"
    if (movie.language && movie.language.length > 0) {
        movie.language.forEach(language => {
            seoTitle += ' - ' + language;
        });
    }
    
    // Add genres with format: " Genre1 Genre2"
    if (movie.genres && movie.genres.length > 0) {
        movie.genres.forEach(genre => {
            seoTitle += ' ' + genre;
        });
    }
    
    seoTitle += ' | Full Movie Download';
    return seoTitle;
}

// Helper function to generate SEO keywords for movie (matches exact format from user)
function generateMovieSEOKeywords(movie) {
    let keywords = movie.title || '';
    
    // Add languages with format: " - Language1 - Language2"
    if (movie.language && movie.language.length > 0) {
        movie.language.forEach(language => {
            keywords += ' - ' + language;
        });
    }
    
    // Add genres with format: " Genre1 Genre2"
    if (movie.genres && movie.genres.length > 0) {
        movie.genres.forEach(genre => {
            keywords += ' ' + genre;
        });
    }
    
    keywords += ' | Full Movie Download';
    return keywords;
}

// Helper function to generate SEO description for movie
function generateMovieSEODescription(movie) {
    let description = `Watch and download ${movie.title || 'this movie'}`;
    
    if (movie.language && movie.language.length > 0) {
        description += ` in ${movie.language.join(', ')}`;
    }
    
    if (movie.genres && movie.genres.length > 0) {
        description += ` - ${movie.genres.join(', ')}`;
    }
    
    description += '. Stream in HD quality or download for free.';
    
    if (movie.description) {
        description += ' ' + movie.description.substring(0, 150);
    }
    
    return description;
}

// Helper function to generate structured data (JSON-LD) for movie
function generateMovieStructuredData(movie, baseUrl) {
    const structuredData = {
        "@context": "https://schema.org",
        "@type": "Movie",
        "name": movie.title || '',
        "description": movie.description || generateMovieSEODescription(movie),
        "image": movie.imageUrl && movie.imageUrl.startsWith('http') 
            ? movie.imageUrl 
            : `${baseUrl}${movie.imageUrl || '/placeholder.jpg'}`,
        "url": `${baseUrl}${generateMovieUrl(movie)}`
    };
    
    if (movie.genres && movie.genres.length > 0) {
        structuredData["genre"] = movie.genres;
    }
    
    if (movie.language && movie.language.length > 0) {
        structuredData["inLanguage"] = movie.language.join(', ');
    }
    
    if (movie.starring && movie.starring.length > 0) {
        structuredData["actor"] = movie.starring.map(actor => ({
            "@type": "Person",
            "name": actor
        }));
    }
    
    if (movie.category && movie.category.length > 0) {
        structuredData["category"] = movie.category.join(', ');
    }
    
    return structuredData;
}

// Movie detail route - supports format: /movie/movieId-MovieName
app.get('/movie/:movieSlug', async (req, res) => {
    try {
        const movieSlug = req.params.movieSlug;
        let movieId;
        
        // Extract movie ID from URL format: movieId-MovieName
        // The movieId is the part before the first hyphen
        if (movieSlug.includes('-')) {
            const firstHyphenIndex = movieSlug.indexOf('-');
            movieId = movieSlug.substring(0, firstHyphenIndex);
        } else {
            // Backward compatibility: if no hyphen, treat entire slug as movieId
            movieId = movieSlug;
        }
        
        const movie = await moviesCollection.findOne({ movie_ID: movieId });

        if (!movie) {
            return res.status(404).render('404', { message: 'Movie not found' });
        }
        
        // Generate expected SEO-friendly URL
        const expectedSlug = createMovieSlug(movie.title);
        const expectedUrl = `/movie/${movieId}-${expectedSlug}`;
        
        // Redirect to SEO-friendly URL if using old format or incorrect slug (301 permanent redirect for SEO)
        if (req.originalUrl !== expectedUrl) {
            // If URL doesn't match expected format, redirect to correct one
            return res.redirect(301, expectedUrl);
        }

        // Normalize image URL
        movie.imageUrl = normalizeImageUrl(movie.imageUrl);

        // Get related movies (same genre or category)
        const relatedQuery = {
            movie_ID: { $ne: movieId },
            $or: [
                { genres: { $in: movie.genres || [] } },
                { category: { $in: movie.category || [] } }
            ]
        };

        const relatedMovies = await moviesCollection
            .find(relatedQuery)
            .limit(12)
            .toArray();
        
        // Normalize image URLs
        relatedMovies.forEach(rm => {
            rm.imageUrl = normalizeImageUrl(rm.imageUrl);
        });

        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        const currentUrl = `${baseUrl}${req.originalUrl}`;
        const ogImage = movie.imageUrl && movie.imageUrl.startsWith('http') 
            ? movie.imageUrl 
            : `${baseUrl}${movie.imageUrl || '/placeholder.jpg'}`;

        res.render('movie-detail', {
            movie,
            relatedMovies,
            categories,
            genres,
            title: movie.title,
            seoTitle: generateMovieSEOTitle(movie),
            seoDescription: generateMovieSEODescription(movie),
            seoKeywords: generateMovieSEOKeywords(movie),
            ogType: 'video.movie',
            ogUrl: currentUrl,
            ogImage: ogImage,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl,
            structuredData: generateMovieStructuredData(movie, baseUrl)
        });
    } catch (error) {
        console.error('Error in movie detail route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Genre route
app.get('/genre/:genreName', async (req, res) => {
    try {
        const genreName = decodeURIComponent(req.params.genreName);
        const page = parseInt(req.query.page) || 1;
        const limit = 24;
        const skip = (page - 1) * limit;

        const query = { genres: { $in: [genreName] } };
        const totalMovies = await moviesCollection.countDocuments(query);
        const movies = await moviesCollection
            .find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
        
        // Normalize image URLs
        movies.forEach(movie => {
            movie.imageUrl = normalizeImageUrl(movie.imageUrl);
        });

        const totalPages = Math.ceil(totalMovies / limit);
        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const currentUrl = `${protocol}://${host}${req.originalUrl}`;

        res.render('genre', {
            genreName,
            movies,
            currentPage: page,
            totalPages,
            categories,
            genres,
            title: genreName,
            seoTitle: `${genreName} Movies - Watch & Download | TorrentFunk`,
            seoDescription: `Browse and download ${genreName} movies in HD quality. Watch the latest ${genreName} movies online for free.`,
            seoKeywords: `${genreName} movies, ${genreName} movie download, watch ${genreName} movies, ${genreName} films, ${genreName} movie streaming`,
            ogType: 'website',
            ogUrl: currentUrl,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl
        });
    } catch (error) {
        console.error('Error in genre route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Language listing page - shows all available languages
app.get('/language', async (req, res) => {
    try {
        const languages = await getAllLanguages();
        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const currentUrl = `${protocol}://${host}${req.originalUrl}`;

        res.render('language', {
            languages,
            categories,
            genres,
            title: 'Languages',
            seoTitle: 'Browse Movies by Language - TorrentFunk',
            seoDescription: 'Browse and download movies by language. Find movies in Hindi, English, Tamil, Telugu, and more languages.',
            seoKeywords: 'movies by language, language movies, Hindi movies, English movies, Tamil movies, Telugu movies',
            ogType: 'website',
            ogUrl: currentUrl,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl
        });
    } catch (error) {
        console.error('Error in language listing route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Language route - movies by specific language (supports slug format)
app.get('/language/:languageSlug', async (req, res) => {
    try {
        const languageSlug = req.params.languageSlug;
        const page = parseInt(req.query.page) || 1;
        const limit = 24;
        const skip = (page - 1) * limit;

        // Get all languages and find the one matching the slug
        const allLanguages = await getAllLanguages();
        let languageName = null;
        
        // Find matching language by comparing slugs
        for (const lang of allLanguages) {
            if (createSlug(lang) === languageSlug) {
                languageName = lang;
                break;
            }
        }

        if (!languageName) {
            return res.status(404).render('404', { message: 'Language not found' });
        }

        // Generate expected SEO-friendly URL
        const expectedSlug = createSlug(languageName);
        const expectedUrl = `/language/${expectedSlug}`;
        
        // Redirect to SEO-friendly URL if using old format (301 permanent redirect for SEO)
        if (req.originalUrl !== expectedUrl) {
            return res.redirect(301, expectedUrl);
        }

        const query = { language: { $in: [languageName] } };
        const totalMovies = await moviesCollection.countDocuments(query);
        const movies = await moviesCollection
            .find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
        
        // Normalize image URLs
        movies.forEach(movie => {
            movie.imageUrl = normalizeImageUrl(movie.imageUrl);
        });

        const totalPages = Math.ceil(totalMovies / limit);
        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const currentUrl = `${protocol}://${host}${req.originalUrl}`;

        res.render('language-movies', {
            languageName,
            movies,
            currentPage: page,
            totalPages,
            categories,
            genres,
            title: languageName,
            seoTitle: `${languageName} Movies - Watch & Download | TorrentFunk`,
            seoDescription: `Browse and download ${languageName} movies in HD quality. Watch the latest ${languageName} movies online for free.`,
            seoKeywords: `${languageName} movies, ${languageName} movie download, watch ${languageName} movies, ${languageName} films, ${languageName} movie streaming`,
            ogType: 'website',
            ogUrl: currentUrl,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl
        });
    } catch (error) {
        console.error('Error in language route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Starring route - movies by specific actor (supports slug format)
app.get('/starring/:starringSlug', async (req, res) => {
    try {
        const starringSlug = req.params.starringSlug;
        const page = parseInt(req.query.page) || 1;
        const limit = 24;
        const skip = (page - 1) * limit;

        // Get all starring actors and find the one matching the slug
        const allStarring = await getAllStarring();
        let starringName = null;
        
        // Find matching actor by comparing slugs
        for (const actor of allStarring) {
            if (createSlug(actor) === starringSlug) {
                starringName = actor;
                break;
            }
        }

        if (!starringName) {
            return res.status(404).render('404', { message: 'Actor not found' });
        }

        // Generate expected SEO-friendly URL
        const expectedSlug = createSlug(starringName);
        const expectedUrl = `/starring/${expectedSlug}`;
        
        // Redirect to SEO-friendly URL if using old format (301 permanent redirect for SEO)
        if (req.originalUrl !== expectedUrl) {
            return res.redirect(301, expectedUrl);
        }

        const query = { starring: { $in: [starringName] } };
        const totalMovies = await moviesCollection.countDocuments(query);
        const movies = await moviesCollection
            .find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
        
        // Normalize image URLs
        movies.forEach(movie => {
            movie.imageUrl = normalizeImageUrl(movie.imageUrl);
        });

        const totalPages = Math.ceil(totalMovies / limit);
        const categories = await getAllCategories();
        const genres = await getAllGenres();

        // Generate SEO data
        const protocol = req.protocol;
        const host = req.get('host');
        const currentUrl = `${protocol}://${host}${req.originalUrl}`;

        res.render('starring', {
            starringName,
            movies,
            currentPage: page,
            totalPages,
            categories,
            genres,
            title: starringName,
            seoTitle: `${starringName} Movies - Watch & Download | TorrentFunk`,
            seoDescription: `Browse and download movies starring ${starringName} in HD quality. Watch the latest ${starringName} movies online for free.`,
            seoKeywords: `${starringName} movies, ${starringName} movie download, watch ${starringName} movies, ${starringName} films, ${starringName} movie streaming`,
            ogType: 'website',
            ogUrl: currentUrl,
            canonicalUrl: currentUrl,
            currentUrl: currentUrl
        });
    } catch (error) {
        console.error('Error in starring route:', error);
        res.status(500).send('Internal Server Error');
    }
});

// Function to escape XML special characters
function escapeXml(unsafe) {
    if (!unsafe) return '';
    return unsafe
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

// Function to clean CDATA content (escape CDATA end markers)
function cleanCData(content) {
    if (!content) return '';
    // Only escape the CDATA end marker, other characters are allowed in CDATA
    return content.replace(/]]>/g, ']]&gt;');
}

// Helper function to generate sitemap index
function generateSitemapIndex(baseUrl, sitemaps) {
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
    xml += '<sitemapindex xmlns="https://www.sitemaps.org/schemas/sitemap/0.9">\n';
    
    const currentDate = new Date().toISOString().split('T')[0];
    
    sitemaps.forEach(sitemap => {
        xml += '  <sitemap>\n';
        xml += `    <loc>${baseUrl}${sitemap}</loc>\n`;
        xml += `    <lastmod>${currentDate}</lastmod>\n`;
        xml += '  </sitemap>\n';
    });
    
    xml += '</sitemapindex>';
    return xml;
}

// Helper function to generate a sitemap for a list of items
function generateSitemap(baseUrl, items, urlGenerator, currentDate) {
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
    xml += '<urlset xmlns="https://www.sitemaps.org/schemas/sitemap/0.9"\n';
    xml += '        xmlns:image="https://www.google.com/schemas/sitemap-image/1.1"\n';
    xml += '        xmlns:video="https://www.google.com/schemas/sitemap-video/1.1">\n\n';
    
    // Add items to sitemap
    items.forEach(item => {
        xml += urlGenerator(baseUrl, item, currentDate);
    });
    
    xml += '</urlset>';
    return xml;
}

// Sitemap index route
app.get('/sitemap.xml', async (req, res) => {
    try {
        const protocol = 'https';
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        
        // List all sitemaps
        const sitemaps = [
            '/sitemap-pages.xml',
            '/sitemap-movies.xml',
            '/sitemap-categories.xml',
            '/sitemap-genres.xml',
            '/sitemap-languages.xml',
            '/sitemap-starring.xml'
        ];
        
        const xml = generateSitemapIndex(baseUrl, sitemaps);
        
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(xml);
    } catch (error) {
        console.error('Error generating sitemap index:', error);
        res.status(500).send('Error generating sitemap index');
    }
});

// Pages sitemap (home, search, etc.)
app.get('/sitemap-pages.xml', async (req, res) => {
    try {
        const protocol = 'https';
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        const currentDate = new Date().toISOString().split('T')[0];
        
        // Static pages
        const pages = [
            { url: '/', priority: '1.0', changefreq: 'daily' },
            { url: '/search', priority: '0.8', changefreq: 'weekly' }
        ];
        
        // Generate URLs for pages
        const pageUrlGenerator = (baseUrl, page, currentDate) => {
            return `  <url>
    <loc>${baseUrl}${page.url}</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
  </url>
`;
        };
        
        const xml = generateSitemap(baseUrl, pages, pageUrlGenerator, currentDate);
        
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(xml);
    } catch (error) {
        console.error('Error generating pages sitemap:', error);
        res.status(500).send('Error generating pages sitemap');
    }
});

// Movies sitemap
app.get('/sitemap-movies.xml', async (req, res) => {
    try {
        const protocol = 'https';
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        const currentDate = new Date().toISOString().split('T')[0];
        
        // Fetch all movies
        const movies = await moviesCollection
            .find({})
            .sort({ createdAt: -1 })
            .toArray();
        
        // Generate URLs for movies
        const movieUrlGenerator = (baseUrl, movie, currentDate) => {
            // Use SEO-friendly URL format
            const movieUrl = generateMovieUrl(movie);
            const lastmod = movie.lastUpdated 
                ? new Date(movie.lastUpdated).toISOString().split('T')[0]
                : (movie.createdAt 
                    ? new Date(movie.createdAt).toISOString().split('T')[0]
                    : currentDate);
            
            let url = '  <url>\n';
            url += `    <loc>${baseUrl}${escapeXml(movieUrl)}</loc>\n`;
            url += `    <lastmod>${lastmod}</lastmod>\n`;
            url += '    <changefreq>weekly</changefreq>\n';
            url += '    <priority>0.8</priority>\n';
            
            // Add image if available
            if (movie.imageUrl) {
                const imageUrl = movie.imageUrl.startsWith('http') 
                    ? escapeXml(movie.imageUrl)
                    : escapeXml(`${baseUrl}${movie.imageUrl.startsWith('/') ? movie.imageUrl : '/' + movie.imageUrl}`);
                url += '    <image:image>\n';
                url += `      <image:loc>${imageUrl}</image:loc>\n`;
                if (movie.title) {
                    const title = cleanCData(movie.title);
                    url += `      <image:title><![CDATA[${title} – MoviesHUB]]></image:title>\n`;
                }
                url += '    </image:image>\n';
            }
            
            url += '  </url>\n';
            return url;
        };
        
        const xml = generateSitemap(baseUrl, movies, movieUrlGenerator, currentDate);
        
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(xml);
    } catch (error) {
        console.error('Error generating movies sitemap:', error);
        res.status(500).send('Error generating movies sitemap');
    }
});

// Categories sitemap
app.get('/sitemap-categories.xml', async (req, res) => {
    try {
        const protocol = 'https';
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        const currentDate = new Date().toISOString().split('T')[0];
        
        const categories = await getAllCategories();
        
        // Generate URLs for categories
        const categoryUrlGenerator = (baseUrl, category, currentDate) => {
            const categoryEncoded = encodeURIComponent(category);
            return `  <url>
    <loc>${baseUrl}/category/${categoryEncoded}</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.7</priority>
  </url>
`;
        };
        
        const xml = generateSitemap(baseUrl, categories, categoryUrlGenerator, currentDate);
        
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(xml);
    } catch (error) {
        console.error('Error generating categories sitemap:', error);
        res.status(500).send('Error generating categories sitemap');
    }
});

// Genres sitemap
app.get('/sitemap-genres.xml', async (req, res) => {
    try {
        const protocol = 'https';
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        const currentDate = new Date().toISOString().split('T')[0];
        
        const genres = await getAllGenres();
        
        // Generate URLs for genres
        const genreUrlGenerator = (baseUrl, genre, currentDate) => {
            const genreEncoded = encodeURIComponent(genre);
            return `  <url>
    <loc>${baseUrl}/genre/${genreEncoded}</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.7</priority>
  </url>
`;
        };
        
        const xml = generateSitemap(baseUrl, genres, genreUrlGenerator, currentDate);
        
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(xml);
    } catch (error) {
        console.error('Error generating genres sitemap:', error);
        res.status(500).send('Error generating genres sitemap');
    }
});

// Languages sitemap
app.get('/sitemap-languages.xml', async (req, res) => {
    try {
        const protocol = 'https';
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        const currentDate = new Date().toISOString().split('T')[0];
        
        const languages = await getAllLanguages();
        
        // Add language listing page
        const languagePages = [
            { name: '', url: '/language', priority: '0.8' },
            ...languages.map(lang => ({
                name: lang,
                url: generateLanguageUrl(lang),
                priority: '0.7'
            }))
        ];
        
        // Generate URLs for languages
        const languageUrlGenerator = (baseUrl, langPage, currentDate) => {
            return `  <url>
    <loc>${baseUrl}${langPage.url}</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>${langPage.priority}</priority>
  </url>
`;
        };
        
        const xml = generateSitemap(baseUrl, languagePages, languageUrlGenerator, currentDate);
        
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(xml);
    } catch (error) {
        console.error('Error generating languages sitemap:', error);
        res.status(500).send('Error generating languages sitemap');
    }
});

// Starring sitemap
app.get('/sitemap-starring.xml', async (req, res) => {
    try {
        const protocol = 'https';
        const host = req.get('host');
        const baseUrl = `${protocol}://${host}`;
        const currentDate = new Date().toISOString().split('T')[0];
        
        const starring = await getAllStarring();
        
        // Generate URLs for starring actors
        const starringUrlGenerator = (baseUrl, actor, currentDate) => {
            const actorUrl = generateStarringUrl(actor);
            return `  <url>
    <loc>${baseUrl}${actorUrl}</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.7</priority>
  </url>
`;
        };
        
        const xml = generateSitemap(baseUrl, starring, starringUrlGenerator, currentDate);
        
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.send(xml);
    } catch (error) {
        console.error('Error generating starring sitemap:', error);
        res.status(500).send('Error generating starring sitemap');
    }
});

// Robots.txt route
app.get('/robots.txt', (req, res) => {
    const protocol = req.protocol;
    const host = req.get('host');
    res.type('text/plain');
    res.send(`User-agent: *\nAllow: /\nSitemap: ${protocol}://${host}/sitemap.xml\n`);
});

// Start server
async function startServer() {
    await connectToMongoDB();
    app.listen(PORT,'127.0.0.1', () => {
        console.log(`🚀 Server running on http://localhost:${PORT}`);
    });
}

startServer().catch(console.error);

