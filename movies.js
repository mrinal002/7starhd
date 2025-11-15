const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { MongoClient } = require('mongodb');

// MongoDB connection URI - replace with your MongoDB connection string
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const DB_NAME = 'moviesDB';
const COLLECTION_NAME = 'todaypkMovies';

// MongoDB client instance
let client;
let db;
let moviesCollection;

// Connect to MongoDB
async function connectToMongoDB() {
    try {
        client = new MongoClient(MONGODB_URI);
        await client.connect();
        console.log('✅ Connected to MongoDB');
        
        db = client.db(DB_NAME);
        moviesCollection = db.collection(COLLECTION_NAME);
        
        // Create index on movie_ID for faster lookups
        await moviesCollection.createIndex({ movie_ID: 1 }, { unique: true });
        
        return { db, moviesCollection };
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
        throw error;
    }
}

// Function to remove duplicate download links based on the 'name' property
function removeDuplicateLinks(links) {
    if (!Array.isArray(links)) return [];
    
    const uniqueLinks = [];
    const seenNames = new Set();
    
    for (const link of links) {
        if (link && link.name && !seenNames.has(link.name)) {
            seenNames.add(link.name);
            uniqueLinks.push(link);
        }
    }
    
    console.log(`Removed ${links.length - uniqueLinks.length} duplicate download links`);
    return uniqueLinks;
}

// Update downloadLinks1 for existing movies or create new movie record
async function updateDownloadLinks1(movie, downloadLinks1) {
    if (!movie?.movie_ID || !downloadLinks1 || !Array.isArray(downloadLinks1)) {
        console.log('Invalid input for updating movie');
        return null;
    }

    // Remove duplicate download links
    const uniqueLinks = removeDuplicateLinks(downloadLinks1);
    
    try {
        // Try to update existing movie's downloadLinks1
        const updateResult = await moviesCollection.updateOne(
            { movie_ID: movie.movie_ID },
            { 
                $set: { 
                    downloadLinks1: uniqueLinks,
                    lastUpdated: new Date().toISOString()
                },
                $setOnInsert: {
                    title: movie.title,
                    genres: movie.genres || [],
                    language: movie.language || [],
                    description: movie.description || '',
                    imageUrl: movie.imageUrl || '',
                    //downloadLinks: movie.downloadLinks || [],
                    createdAt: new Date().toISOString()
                }
            },
            { upsert: true }
        );
        
        if (updateResult.upsertedCount > 0) {
            console.log(`✅ Created new movie: ${movie.title} (${movie.movie_ID})`);
        } else if (updateResult.modifiedCount > 0) {
            console.log(`✅ Updated downloadLinks1 for: ${movie.title} (${movie.movie_ID})`);
        } else {
            console.log(`ℹ️  No changes made to: ${movie.title} (${movie.movie_ID})`);
        }
        
        return updateResult;
    } catch (error) {
        console.error('❌ Error updating downloadLinks1 in MongoDB:', error);
        return null;
    }
}

// Close MongoDB connection
async function closeMongoDBConnection() {
    try {
        if (client) {
            await client.close();
            console.log('✅ MongoDB connection closed');
        }
    } catch (error) {
        console.error('❌ Error closing MongoDB connection:', error);
    }
}

// Configuration
const BASE_URL = 'https://moviesnation.study/';
const TEST_JSON_PATH = path.join(__dirname, 'test.json');
const OUTPUT_JSON_PATH = path.join(__dirname, 'test.json');

// Helper function to retry requests with exponential backoff
async function retryRequest(url, options = {}, maxRetries = 5) {
    for (let i = 0; i < maxRetries; i++) {
        try {
            const response = await axios.get(url, {
                ...options,
                validateStatus: function (status) {
                    return status >= 200 && status < 500;
                },
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9',
                    'Referer': 'https://moviesnation.study/',
                },
                timeout: 30000
            });
            return response;
        } catch (error) {
            if (i === maxRetries - 1) throw error;
            const delay = Math.min(2000 * Math.pow(2, i), 30000);
            console.log(`Retry ${i + 1}/${maxRetries} failed, waiting ${delay}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}


// Function to search IMDB for a movie title
async function searchIMDB(title) {
    try {
        // Clean up the title - remove download, quality info, etc.
        const cleanTitle = title
            .replace(/download\s*/gi, '')
            .replace(/\|.*$/, '')
            .replace(/\s*\(\d{4}\)\s*$/, '')
            .replace(/\s+/g, ' ')
            .trim();
            
        const encodedTitle = encodeURIComponent(cleanTitle);
        const searchUrl = `https://www.imdb.com/find?q=${encodedTitle}&ref_=nv_sr_srsg_0`;
        
        console.log(`🔍 Searching IMDB for: "${cleanTitle}"`);
        
        const response = await retryRequest(searchUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9'
            },
            timeout: 30000,
            maxRedirects: 5
        });
        
        const $ = cheerio.load(response.data);
        
        // Look in the "Titles" section first
        const titlesSection = $('section[data-testid="find-results-section-title"]');
        
        if (titlesSection.length === 0) {
            console.log(`⚠️  No titles section found for: "${cleanTitle}"`);
            return null;
        }
        
        // Find the first title link within the Titles section
        const titleLink = titlesSection.find('.ipc-metadata-list-summary-item a[href*="/title/tt"]').first() ||
                         titlesSection.find('a[href*="/title/tt"]').first();
        
        if (titleLink.length === 0) {
            console.log(`⚠️  No title link found for: "${cleanTitle}"`);
            return null;
        }
        
        // Extract IMDB ID
        const href = titleLink.attr('href');
        const match = href.match(/\/title\/(tt\d+)/);
        
        if (match && match[1]) {
            console.log(`✅ Found IMDB ID: ${match[1]} for "${cleanTitle}"`);
            return match[1];
        }
        
        console.log(`⚠️  Could not extract IMDB ID for: "${cleanTitle}"`);
        return null;
    } catch (error) {
        console.error(`❌ Error searching IMDB for "${title}":`, error.message);
        return null;
    }
}

// Function to load existing movies from test.json
function loadExistingMovies() {
    try {
        if (fs.existsSync(TEST_JSON_PATH)) {
            const data = fs.readFileSync(TEST_JSON_PATH, 'utf8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.error('Error loading existing movies:', error);
    }
    return { total: 0, movies: [] };
}

// Function to download image from URL
async function downloadImage(url, movieTitle) {
    try {
        // Create images directory if it doesn't exist
        const imagesDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(imagesDir)) {
            fs.mkdirSync(imagesDir);
        }

        // Clean up the movie title for filename
        const cleanTitle = movieTitle
            .replace(/[^a-z0-9]/gi, '_')
            .replace(/_{2,}/g, '_')
            .toLowerCase();
            
        // Get file extension from URL
        const ext = path.extname(url.split('?')[0]) || '.jpg';
        const filename = `${cleanTitle}${ext}`;
        const filepath = path.join(imagesDir, filename);
        
        // Skip if file already exists
        if (fs.existsSync(filepath)) {
            console.log(`ℹ️  Image already exists: ${filename}`);
            return `uploads/${filename}`;
        }

        console.log(`⬇️  Downloading image: ${url}`);
        
        return new Promise((resolve, reject) => {
            const file = fs.createWriteStream(filepath);
            https.get(url, response => {
                response.pipe(file);
                file.on('finish', () => {
                    file.close();
                    console.log(`✅ Downloaded image: ${filename}`);
                    resolve(`uploads/${filename}`);
                });
            }).on('error', err => {
                fs.unlink(filepath, () => {}); // Delete the file if there's an error
                console.error(`❌ Error downloading image: ${url}`, err.message);
                resolve(null);
            });
        });
    } catch (error) {
        console.error('Error in downloadImage:', error);
        return null;
    }
}

// Function to process movies and update downloadLinks1 in MongoDB if needed
async function processMovies(moviesData) {
    if (!moviesData?.movies?.length) {
        console.log('No movies to process');
        return;
    }

    try {
        // Connect to MongoDB
        await connectToMongoDB();
        
        console.log(`✅ Processing ${moviesData.movies.length} movies`);
        
        // Process each movie to update or create record
        for (const movie of moviesData.movies) {
            if (movie.movie_ID) {
                console.log(`🔄 Processing movie: ${movie.title} (${movie.movie_ID})`);
                await updateDownloadLinks1(movie, movie.downloadLinks || []);
            }
        }
        
        console.log('✅ Finished processing all movies');
    } catch (error) {
        console.error('❌ Error processing movies:', error);
    } finally {
        // Close MongoDB connection
        await closeMongoDBConnection();
    }
}

// Function to extract movie details from a movie page
async function fetchMovieDetails(movieUrl, existingMovies) {
    try {
        console.log(`\n🌐 Fetching movie details: ${movieUrl}`);
        const response = await retryRequest(movieUrl);
        const $ = cheerio.load(response.data);
        
        // Extract and clean up the title
        let title = $('h1.entry-title').text().trim();
        
        // Clean up the title by removing common patterns
        title = title
            .replace(/^\s*Download\s*/i, '')  // Remove 'Download' from start
            .replace(/\|.*$/, '')              // Remove everything after first '|'
            .replace(/\s*\(\d{4}\)/i, '')     // Remove year in parentheses
            .replace(/\s*Full Movie.*$/i, '')  // Remove 'Full Movie' and anything after
            .replace(/\s*480p.*$/i, '')        // Remove quality info
            .replace(/\s*720p.*$/i, '')
            .replace(/\s*1080p.*$/i, '')
            .replace(/\s*HDTV.*$/i, '')
            .replace(/\s*WEB-DL.*$/i, '')
            .replace(/\s*WEBRip.*$/i, '')
            .replace(/\s*BluRay.*$/i, '')
            .replace(/\s*\[.*?\]/g, '')       // Remove anything in brackets
            .replace(/\s+/g, ' ')              // Replace multiple spaces with single space
            .replace(/\s*[\-\–]\s*$/, '')     // Remove trailing dash/hyphen
            .trim();
            
        console.log(`📝 Cleaned title: "${title}"`);
        
        // Get image URL and download it
        let imageUrl = $('img.aligncenter').attr('src') || '';
        let localImagePath = '';
        
        // If image URL is relative, make it absolute
        if (imageUrl && !imageUrl.startsWith('http')) {
            const baseUrl = new URL(movieUrl).origin;
            imageUrl = new URL(imageUrl, baseUrl).href;
        }
        
        // Replace moviesflix.wine with moviesnation.study in image URL
        if (imageUrl) {
            imageUrl = imageUrl.replace('moviesflix.wine', 'moviesnation.study');
        }
        
        // Download the image if URL is valid
        if (imageUrl && imageUrl.startsWith('http')) {
            localImagePath = await downloadImage(imageUrl, title) || '';
        }
        
        // Try to find IMDB ID from the page
        let imdbId = null;
        
        // First check if there's an IMDB link on the page
        const imdbLink = $('a[href*="imdb.com/title/tt"]').attr('href');
        if (imdbLink) {
            const match = imdbLink.match(/imdb\.com\/title\/(tt\d+)/i);
            if (match && match[1]) {
                imdbId = match[1];
                console.log(`🔗 Found IMDB ID in page: ${imdbId}`);
            }
        }
        
        // If no IMDB link found, try to search by title
        if (!imdbId) {
            imdbId = await searchIMDB(title);
        }
        
        // Extract description
        let description = '';
        $('p').each((i, el) => {
            const text = $(el).text().trim();
            if (text.length > 50 && !description) {
                description = text;
            }
        });
        
        // Extract genres
        const genres = [];
        $('.border-b a[href*="/category/"]').each((i, el) => {
            const genre = $(el).text().trim();
            if (genre && !genres.includes(genre)) {
                genres.push(genre);
            }
        });
        
        // Extract language
        const language = [];
        const langText = $('div:contains("Language :")').text().trim();
        if (langText.includes('Hindi')) language.push('Hindi Dubbed');
        if (langText.includes('English')) language.push('English');
        
        // Extract download links
        const downloadLinks = [];
        let currentCategory = ''; 
        $('h3').each((i, el) => {
            const text = $(el).text().trim();
            const link = $(el).find('a').attr('href');
            
            if (
                text.match(/(WEBRip|WEB-DL|HDTS|CAMRip|HQ|Dubbed)/i) &&
                !text.match(/480p|720p|1080p/i)
            ) {
                // Save as current category
                currentCategory = text.replace(/[:\-]+/g, '').trim();
                return;
            }
            if (text.match(/480p|720p|1080p/i) && link) {
                const name =
                  (currentCategory ? currentCategory + '  ' : '') + text.trim();

                downloadLinks.push({
                  name,
                  link,
                });
              }
        });
        
        // Check if movie already exists by IMDB ID or title
        let existingIndex = -1;
        
        // First try to find by IMDB ID if we have one
        if (imdbId) {
            existingIndex = existingMovies.movies.findIndex(m => m.movie_ID === imdbId);
            if (existingIndex >= 0) {
                console.log(`🔍 Found existing movie by IMDB ID: ${imdbId}`);
            }
        }
        
        // If not found by IMDB ID, try to find by title
        if (existingIndex === -1) {
            existingIndex = existingMovies.movies.findIndex(m => 
                m.title.toLowerCase() === title.toLowerCase()
            );
            if (existingIndex >= 0) {
                console.log(`🔍 Found existing movie by title: "${title}"`);
            }
        }
        
        // If still not found, generate a new ID
        const movieId = imdbId || `tt${Math.floor(10000000 + Math.random() * 90000000)}`;
        
        const movieData = {
            title: title,
            movie_ID: movieId,
            genres: genres,
            //category: null,
            language: language,
            //starring: null,
            //tags: null,
            description: description,
            imageUrl: localImagePath || imageUrl, // Use local path if downloaded, otherwise use original URL
            downloadLinks: downloadLinks,
            lastUpdated: new Date().toISOString()
        };
        
        if (existingIndex >= 0) {
            // Update existing movie
            console.log(`🔄 Updating existing movie: ${title}`);
            existingMovies.movies[existingIndex] = {
                ...existingMovies.movies[existingIndex],
                ...movieData,
                downloadLinks: [...(existingMovies.movies[existingIndex].downloadLinks || []), ...downloadLinks]
            };
        } else {
            // Add new movie
            console.log(`➕ Adding new movie: ${title}`);
            existingMovies.movies.push(movieData);
            existingMovies.total++;
        }
        
        return existingMovies;
        
    } catch (error) {
        console.error(`❌ Error fetching movie details (${movieUrl}):`, error.message);
        return existingMovies;
    }
}

// Function to extract movie links from a single page
async function extractMovieLinksFromPage(pageUrl) {
    try {
        console.log(`\n🌐 Fetching page: ${pageUrl}`);
        const response = await retryRequest(pageUrl);
        const $ = cheerio.load(response.data);
        
        const movieLinks = [];
        $('h3.entry-title a').each((i, el) => {
            const href = $(el).attr('href');
            if (href && href.includes('download-')) {
                movieLinks.push(href);
            }
        });
        
        console.log(`✅ Found ${movieLinks.length} movie links on page ${pageUrl}`);
        return movieLinks;
    } catch (error) {
        console.error(`❌ Error extracting movie links from ${pageUrl}:`, error.message);
        return [];
    }
}

// Function to get total number of pages
async function getTotalPages() {
    try {
        console.log('\n🔍 Determining total number of pages...');
        const response = await retryRequest(BASE_URL);
        const $ = cheerio.load(response.data);
        
        // Find the last page number from pagination
        const lastPageLink = $('.wp-pagenavi a.last').attr('href');
        if (lastPageLink) {
            const match = lastPageLink.match(/\/page\/(\d+)\//);
            if (match && match[1]) {
                const totalPages = parseInt(match[1], 10);
                console.log(`📚 Total pages found: ${totalPages}`);
                return totalPages;
            }
        }
        
        // Fallback to a reasonable number if we can't determine the total
        console.log('⚠️  Could not determine total pages, defaulting to 201');
        return 201;
    } catch (error) {
        console.error('❌ Error getting total pages:', error.message);
        return 201; // Default to 201 if we can't determine the total
    }
}

// Main function to scrape Movies Nation
async function scrapeMoviesNation() {
    try {
        console.log('🚀 Starting Movies Nation scraper...');
        
        // Load existing movies
        const existingData = loadExistingMovies();
        const allMovieLinks = [];
        
        // Get total number of pages
        const totalPages = await getTotalPages();
        
        // Process each page
        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
            const pageUrl = pageNum === 1 ? BASE_URL : `${BASE_URL}page/${pageNum}/`;
            
            try {
                const pageLinks = await extractMovieLinksFromPage(pageUrl);
                allMovieLinks.push(...pageLinks);
                
                // Save progress after each page
                console.log(`📊 Total unique movie links collected so far: ${new Set(allMovieLinks).size}`);
                
                // Be nice to the server - add a delay between page requests
                if (pageNum < totalPages) {
                    const delay = 3000 + Math.random() * 2000; // 3-5 second delay
                    console.log(`⏳ Waiting ${Math.round(delay/1000)} seconds before next page...`);
                    await new Promise(resolve => setTimeout(resolve, delay));
                }
                
            } catch (error) {
                console.error(`❌ Error processing page ${pageNum}:`, error.message);
                // Continue with next page even if one fails
                continue;
            }
        }
        
        // Remove duplicate links
        const uniqueMovieLinks = [...new Set(allMovieLinks)];
        console.log(`\n🎉 Finished collecting ${uniqueMovieLinks.length} unique movie links from ${totalPages} pages`);
        
        // Process each movie
        for (let i = 0; i < uniqueMovieLinks.length; i++) {
            const link = uniqueMovieLinks[i];
            try {
                console.log(`\n📽️  Processing movie ${i + 1} of ${uniqueMovieLinks.length}`);
                await fetchMovieDetails(link, existingData);
                
                // Save progress after each movie
                saveMovies(existingData);
                
                // Add a small delay between movie requests
                if (i < uniqueMovieLinks.length - 1) {
                    const delay = 2000 + Math.random() * 1000; // 2-3 second delay
                    console.log(`⏳ Waiting ${Math.round(delay/1000)} seconds before next movie...`);
                    await new Promise(resolve => setTimeout(resolve, delay));
                }
                
            } catch (error) {
                console.error(`❌ Error processing ${link}:`, error.message);
                // Continue with next movie even if one fails
                continue;
            }
        }
        
        console.log('\n✅ Scraping completed successfully!');
        return existingData;
        
    } catch (error) {
        console.error('❌ Error in scrapeMoviesNation:', error);
        throw error;
    }
}

// Run the scraper
(async () => {
    try {
        const result = await scrapeMoviesNation();
        await processMovies(result);
    } catch (error) {
        console.error('Fatal error:', error);
        process.exit(1);
    } finally {
        // Ensure MongoDB connection is closed even if there's an error
        await closeMongoDBConnection().catch(console.error);
    }
})();