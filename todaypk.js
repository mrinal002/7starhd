const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');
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
        // For MongoDB 4.4.0 and later, use the simplified connection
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

// Save movies to MongoDB
async function saveToMongoDB(movies) {
    if (!movies || movies.length === 0) {
        console.log('No movies to save to MongoDB');
        return;
    }

    try {
        // Prepare bulk operations
        const bulkOps = movies.map(movie => ({
            updateOne: {
                filter: { movie_ID: movie.movie_ID },
                update: { $set: movie },
                upsert: true
            }
        }));

        // Execute bulk write
        const result = await moviesCollection.bulkWrite(bulkOps, { ordered: false });
        
        console.log('\n📊 MongoDB Update Summary:');
        console.log(`   - Matched: ${result.matchedCount}`);
        console.log(`   - Modified: ${result.modifiedCount}`);
        console.log(`   - Inserted: ${result.upsertedCount}`);
        
        return result;
    } catch (error) {
        console.error('Error saving to MongoDB:', error);
        throw error;
    }
}

// Close MongoDB connection
async function closeMongoDBConnection() {
    if (client) {
        await client.close();
        console.log('✅ MongoDB connection closed');
    }
}

// Helper function to retry requests with exponential backoff
async function retryRequest(url, options, maxRetries = 5) {
    for (let i = 0; i < maxRetries; i++) {
        try {
            if (i > 0) {
                console.log(`   ⏳ Retry attempt ${i + 1}/${maxRetries}...`);
            }
            const response = await axios.get(url, {
                ...options,
                validateStatus: function (status) {
                    return status >= 200 && status < 500;
                }
            });
            if (response.status >= 400) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            if (i > 0) {
                console.log(`   ✅ Success on attempt ${i + 1}!`);
            }
            return response;
        } catch (error) {
            const delay = Math.min(5000 * Math.pow(2, i), 30000); // Exponential backoff, max 30s
            console.log(`   ❌ Attempt ${i + 1}/${maxRetries} failed: ${error.code || error.message}`);
            if (error.response) {
                console.log(`      HTTP Status: ${error.response.status}`);
            }
            if (i === maxRetries - 1) {
                console.error(`   ⛔ All ${maxRetries} attempts failed for ${url}`);
                throw error;
            }
            console.log(`   ⏱️  Waiting ${delay/1000}s before retry...`);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

// Function to scrape a single page
async function scrapePage(url) {
    try {
        console.log(`📡 Fetching page: ${url}`);
        
        const response = await retryRequest(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Accept-Encoding': 'gzip, deflate, br',
                'Connection': 'keep-alive',
                'Upgrade-Insecure-Requests': '1',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
                'Sec-Fetch-User': '?1',
                'Cache-Control': 'max-age=0',
                'Referer': 'https://www1.todaypk.ink/'
            },
            timeout: 60000,
            maxRedirects: 10,
            decompress: true
        });
        
        const $ = cheerio.load(response.data);
        const movies = [];
        
        // Find all entry-title h2 elements
        $('h2.entry-title').each((index, element) => {
            const titleElement = $(element).find('a');
            const title = titleElement.text().trim();
            const href = titleElement.attr('href');
            
            if (title) {
                movies.push({
                    title: title,
                    link: href || null,
                    movie_ID: null
                });
            }
        });
        
        return { movies, $ };
    } catch (error) {
        console.error(`Error scraping page ${url}:`, error.message);
        throw error;
    }
}

// Helper function to construct full URL
function constructFullUrl(href, baseUrl) {
    if (href.startsWith('http://') || href.startsWith('https://')) {
        return href;
    }
    
    // Remove trailing slash from baseUrl
    const cleanBaseUrl = baseUrl.replace(/\/$/, '');
    
    // Ensure href starts with /
    const cleanHref = href.startsWith('/') ? href : '/' + href;
    
    return cleanBaseUrl + cleanHref;
}

// Function to get all pagination links
function getPaginationLinks($) {
    const pageLinks = new Set();
    const baseUrl = 'https://www1.todaypk.ink';
    
    // Find pagination container
    const pagination = $('.loop-nav-inner');
    if (pagination.length > 0) {
        // Get all page links (excluding "Next" link)
        pagination.find('a').each((index, element) => {
            const href = $(element).attr('href');
            const linkText = $(element).text().trim();
            
            // Skip "Next" link, we'll get all numbered pages
            if (href && !linkText.includes('Next') && !linkText.includes('»')) {
                const fullUrl = constructFullUrl(href, baseUrl);
                pageLinks.add(fullUrl);
            }
        });
    }
    
    return Array.from(pageLinks);
}

// Function to scrape movie titles from todaypk.ink (with pagination)
async function scrapeTodayPk() {
    try {
        console.log('='.repeat(60));
        console.log('🌐 Opening https://www1.todaypk.ink/');
        console.log('='.repeat(60));
        
        const baseUrl = 'https://www1.todaypk.ink/';
        const allMovies = [];
        const visitedPages = new Set();
        
        // Start with the first page
        let currentUrl = baseUrl;
        let pageNumber = 1;
        
        while (currentUrl && !visitedPages.has(currentUrl)) {
            visitedPages.add(currentUrl);
            console.log(`\n📄 Scraping page ${pageNumber}: ${currentUrl}`);
            
            const { movies, $ } = await scrapePage(currentUrl);
            allMovies.push(...movies);
            console.log(`   ✅ Found ${movies.length} movies on page ${pageNumber}`);
            
            // Try to find "Next" link first (most reliable)
            let nextPageUrl = null;
            const nextPageLink = $('.loop-nav-inner a').filter((index, element) => {
                const linkText = $(element).text().trim();
                return linkText.includes('Next') || linkText === '»';
            }).first();
            
            if (nextPageLink.length > 0) {
                const nextHref = nextPageLink.attr('href');
                if (nextHref) {
                    const fullNextUrl = constructFullUrl(nextHref, baseUrl);
                    if (!visitedPages.has(fullNextUrl)) {
                        nextPageUrl = fullNextUrl;
                    }
                }
            }
            
            // If no "Next" link found, try to get all pagination links and find the next unvisited one
            if (!nextPageUrl) {
                const paginationLinks = getPaginationLinks($);
                // Sort links to visit in order (extract page number from URL)
                const sortedLinks = Array.from(paginationLinks).sort((a, b) => {
                    const pageNumA = parseInt(a.match(/page\/(\d+)/)?.[1] || '0');
                    const pageNumB = parseInt(b.match(/page\/(\d+)/)?.[1] || '0');
                    return pageNumA - pageNumB;
                });
                
                for (const link of sortedLinks) {
                    if (!visitedPages.has(link)) {
                        nextPageUrl = link;
                        break;
                    }
                }
            }
            
            currentUrl = nextPageUrl;
            pageNumber++;
            
            // Add delay between pages
            if (currentUrl) {
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }
        
        console.log('');
        console.log(`✅ Successfully extracted ${allMovies.length} movie titles from ${pageNumber - 1} page(s)`);
        console.log('='.repeat(60));
        console.log('');
        
        return allMovies;
    } catch (error) {
        console.error('Error scraping todaypk.ink:', error.message);
        console.error('Full error:', error.code, error.response?.status);
        
        // If connection fails, provide instructions
        if (error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT') {
            console.error('\n⚠️  Connection issue detected. Possible reasons:');
            console.error('1. The website may be blocking automated requests');
            console.error('2. Network/firewall restrictions');
            console.error('3. The website may be temporarily unavailable');
            console.error('\nYou can try:');
            console.error('- Check your internet connection');
            console.error('- Try accessing the website in a browser first');
            console.error('- Wait a few minutes and try again');
        }
        throw error;
    }
}

// Function to search IMDB for a movie title
async function searchIMDB(title) {
    try {
        // Encode the title for URL
        const encodedTitle = encodeURIComponent(title);
        const searchUrl = `https://www.imdb.com/find?q=${encodedTitle}&ref_=nv_sr_srsg_0`;
        
        console.log(`Searching IMDB for: ${title}`);
        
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
        
        // Priority 1 ONLY: Look specifically in the "Titles" section
        // The Titles section has data-testid="find-results-section-title"
        // If not found, skip this movie and move to the next one
        const titlesSection = $('section[data-testid="find-results-section-title"]');
        
        if (titlesSection.length === 0) {
            console.log(`⚠️  Titles section not found - Skipping: ${title}`);
            return null;
        }
        
        // Find the first title link within the Titles section
        let titleLink = titlesSection.find('.ipc-metadata-list-summary-item a[href*="/title/tt"]').first();
        
        // If not found in metadata list, try other selectors within the section
        if (titleLink.length === 0) {
            titleLink = titlesSection.find('a[href*="/title/tt"]').first();
        }
        
        // If still not found in Titles section, skip this movie
        if (titleLink.length === 0) {
            console.log(`⚠️  No title link found in Titles section - Skipping: ${title}`);
            return null;
        }
        
        // Extract IMDB ID from the found link
        const href = titleLink.attr('href');
        const match = href.match(/\/title\/(tt\d+)/);
        if (match && match[1]) {
            console.log(`✅ Found IMDB ID: ${match[1]} for ${title}`);
            return match[1];
        }
        
        console.log(`⚠️  Could not extract IMDB ID - Skipping: ${title}`);
        return null;
    } catch (error) {
        console.error(`Error searching IMDB for "${title}":`, error.message);
        return null;
    }
}

// Function to download and save image
async function downloadImage(imageUrl, movieTitle) {
    try {
        if (!imageUrl || !movieTitle) {
            return null;
        }
        
        // Create thumble directory if it doesn't exist
        const thumbleDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(thumbleDir)) {
            fs.mkdirSync(thumbleDir, { recursive: true });
        }
        
        // Construct full image URL if it's relative
        const baseUrl = 'https://www1.todaypk.ink';
        const fullImageUrl = imageUrl.startsWith('http') ? imageUrl : baseUrl + imageUrl;
        
        // Get file extension from URL or default to jpg
        let extension = path.extname(imageUrl).toLowerCase();
        if (!extension || extension === '') {
            extension = '.jpg';
        }
        
        // Sanitize movie title for filename (remove invalid characters)
        const sanitizedTitle = movieTitle.replace(/[<>:"/\\|?*]/g, '').trim();
        const filename = `${sanitizedTitle}${extension}`;
        const filepath = path.join(thumbleDir, filename);
        
        console.log(`   🖼️  Downloading image: ${filename}`);
        
        // Download image
        const response = await axios({
            method: 'GET',
            url: fullImageUrl,
            responseType: 'stream',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': 'https://www1.todaypk.ink/'
            },
            timeout: 30000
        });
        
        // Save image to file
        const writer = fs.createWriteStream(filepath);
        response.data.pipe(writer);
        
        return new Promise((resolve, reject) => {
            writer.on('finish', () => {
                console.log(`   ✅ Image saved: ${filename}`);
                resolve(filepath);
            });
            writer.on('error', (error) => {
                console.error(`   ⚠️  Error saving image: ${error.message}`);
                reject(error);
            });
        });
    } catch (error) {
        console.error(`   ⚠️  Error downloading image: ${error.message}`);
        return null;
    }
}

// Function to fetch movie details from the detail page
async function fetchMovieDetails(link, movieTitle) {
    try {
        if (!link) {
            return null;
        }
        
        // Construct full URL
        const baseUrl = 'https://www1.todaypk.ink';
        const fullUrl = link.startsWith('http') ? link : baseUrl + link;
        
        console.log(`   📄 Fetching details from: ${fullUrl}`);
        
        const response = await retryRequest(fullUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Accept-Encoding': 'gzip, deflate, br',
                'Connection': 'keep-alive',
                'Referer': 'https://www1.todaypk.ink/'
            },
            timeout: 30000,
            maxRedirects: 5,
            decompress: true
        });
        
        const $ = cheerio.load(response.data);
        const details = {};
        
        // Extract Genres
        const genres = [];
        $('p').each((index, element) => {
            const text = $(element).text();
            if (text.includes('Genres:')) {
                $(element).find('a[href*="/genre/"]').each((i, genreEl) => {
                    genres.push($(genreEl).text().trim());
                });
            }
        });
        details.genres = genres;
        
        // Extract Category
        const categories = [];
        $('p').each((index, element) => {
            const text = $(element).text();
            if (text.includes('Category:')) {
                $(element).find('a[href*="/category/"]').each((i, catEl) => {
                    categories.push($(catEl).text().trim());
                });
            }
        });
        details.category = categories;
        
        // Extract Released date
        $('p').each((index, element) => {
            const text = $(element).text();
            if (text.includes('Released:')) {
                const releasedText = text.match(/Released:\s*([^<]+)/);
                if (releasedText) {
                    details.released = releasedText[1].trim();
                }
            }
        });
        
        // Extract Language
        const languages = [];
        $('p').each((index, element) => {
            const text = $(element).text();
            if (text.includes('Language:')) {
                $(element).find('a[href*="/language/"]').each((i, langEl) => {
                    languages.push($(langEl).text().trim());
                });
            }
        });
        details.language = languages;
        
        // Extract Starring (actors)
        const starring = [];
        $('p').each((index, element) => {
            const text = $(element).text();
            if (text.includes('Starring:')) {
                $(element).find('a[href*="/actor/"]').each((i, actorEl) => {
                    starring.push($(actorEl).text().trim());
                });
            }
        });
        details.starring = starring;
        
        // Extract Tags
        const tags = [];
        $('p').each((index, element) => {
            const text = $(element).text();
            if (text.includes('Tags:')) {
                $(element).find('a[href*="/tag/"]').each((i, tagEl) => {
                    tags.push($(tagEl).text().trim());
                });
            }
        });
        details.tags = tags;
        
        // Extract Description
        $('div').each((index, element) => {
            const h4 = $(element).find('h4');
            if (h4.length > 0 && h4.text().includes('Description:')) {
                // Get text after the h4 tag
                const descText = $(element).clone().children('h4').remove().end().text().trim();
                if (descText) {
                    details.description = descText;
                }
            }
        });
        
        // Alternative: Look for description in the div structure
        if (!details.description) {
            $('h4').each((index, element) => {
                if ($(element).text().includes('Description:')) {
                    const descText = $(element).next('br').next().text().trim() || 
                                   $(element).parent().text().replace(/.*Description:\s*/i, '').trim();
                    if (descText) {
                        details.description = descText;
                    }
                }
            });
        }
        
        // Extract and download image
        const imageElement = $('img[src*="/uploads/"]').first();
        if (imageElement.length > 0) {
            const imageSrc = imageElement.attr('src');
            if (imageSrc) {
                const ext = imageSrc.split('.').pop();

                // Clean movie title for file naming
                const safeTitle = movieTitle
                    .replace(/[<>:"/\\|?*]+/g, '')  // remove invalid characters
                    .replace(/\s+/g, '_')           // replace spaces with underscores
                    .replace(/[()]+/g, '')         // remove parentheses entirely
                    .replace(/_+/g, '_')           // collapse multiple underscores into one
                    .trim();

                const newImageName = `${safeTitle}.${ext}`;
                const newImageUrl = `/uploads/${newImageName}`;

                console.log(`   📸 Image URL: ${newImageUrl}`);
                console.log(`   📸 Downloading image for: ${safeTitle}`);

                details.imageUrl = newImageUrl;

                // Download and save image
                console.log(`   🖼️  Downloading image: ${newImageName}`);
                await downloadImage(imageSrc, safeTitle);
                console.log(`   ✅ Image saved: ${newImageName}`);
            }
        }
        
        // Extract Download/Watch links
        const downloadLinks = [];
        $('p').each((index, element) => {
            const $p = $(element);
            const text = $p.text();
            
            // Look for paragraphs containing "Watch & Download" or "Download"
            if (text.includes('Watch & Download') || text.includes('Download')) {
                // Find the first bold text as the name
                const nameElement = $p.find('b').first();
                let name = nameElement.text().trim();
                
                // If name contains HTML entities, decode them
                name = name.replace(/&amp;/g, '&');
                
                // Look for habetar.com links first, then other download links
                let downloadLink = null;
                
                // Priority 1: Look for habetar.com links
                const habetarLinks = $p.find('a[href*="habetar.com"]');
                if (habetarLinks.length > 0) {
                    downloadLink = habetarLinks.first().attr('href');
                }
                
                // Priority 2: Look for strwish.com links and convert to habetar.com
                if (!downloadLink) {
                    const strwishLinks = $p.find('a[href*="strwish.com"]');
                    if (strwishLinks.length > 0) {
                        const href = strwishLinks.first().attr('href');
                        if (href) {
                            // Convert strwish.com to habetar.com
                            downloadLink = href.replace('strwish.com', 'habetar.com');
                        }
                    }
                }
                
                // Priority 3: Look for any external download link
                if (!downloadLink) {
                    const allLinks = $p.find('a[href]');
                    for (let i = 0; i < allLinks.length; i++) {
                        const href = $(allLinks[i]).attr('href');
                        if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
                            // Skip todaypk.ink links
                            if (!href.includes('todaypk.ink')) {
                                downloadLink = href;
                                break;
                            }
                        }
                    }
                }
                
                if (name && downloadLink) {
                    downloadLinks.push({
                        name: name,
                        link: downloadLink
                    });
                }
            }
        });
        
        details.downloadLinks = downloadLinks;
        
        return details;
    } catch (error) {
        console.error(`   ⚠️  Error fetching movie details: ${error.message}`);
        return null;
    }
}

// Function to parse HTML from a string (for testing or manual input)
function parseHTMLFromString(htmlString) {
    const $ = cheerio.load(htmlString);
    const movies = [];
    
    // Find all entry-title h2 elements
    $('h2.entry-title').each((index, element) => {
        const titleElement = $(element).find('a');
        const title = titleElement.text().trim();
        const href = titleElement.attr('href');
        
        if (title) {
            movies.push({
                title: title,
                link: href || null,
                movie_ID: null
            });
        }
    });
    
    return movies;
}

// Main function
async function main() {
    try {
        // Connect to MongoDB
        await connectToMongoDB();
        let movies = [];
        
        // Try to scrape from website
        try {
            movies = await scrapeTodayPk();
        } catch (error) {
            console.error('\n❌ Failed to fetch from website. Trying alternative methods...\n');
            
            // Try to read from local HTML file if it exists
            const htmlFile = 'todaypk.html';
            if (fs.existsSync(htmlFile)) {
                console.log(`Reading from local file: ${htmlFile}`);
                const htmlContent = fs.readFileSync(htmlFile, 'utf-8');
                movies = parseHTMLFromString(htmlContent);
                console.log(`Found ${movies.length} movies from local file`);
            } else {
                console.error(`\n💡 Tip: You can save the HTML from todaypk.ink to a file named 'todaypk.html'`);
                console.error('   and the script will automatically use it.\n');
                throw error;
            }
        }
        
        // Search IMDB for each movie
        console.log('='.repeat(60));
        console.log('🔍 Starting IMDB searches...');
        console.log('='.repeat(60));
        for (let i = 0; i < movies.length; i++) {
            const movie = movies[i];
            const imdbId = await searchIMDB(movie.title);
            movie.movie_ID = imdbId;
            
            // Only fetch details if IMDB ID was found (skip movies without IMDB ID)
            if (imdbId && movie.link) {
                const details = await fetchMovieDetails(movie.link, movie.title);
                if (details) {
                    // Merge details into movie object
                    Object.assign(movie, details);
                }
            }
            // Remove unwanted fields
            delete movie.link;
            delete movie.released;            
            // Add a small delay to avoid overwhelming the servers
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
        
        // Save to MongoDB
        if (movies.length > 0) {
            console.log('\n💾 Saving to MongoDB...');
            await saveToMongoDB(movies);
        }
        
        console.log('\n' + '='.repeat(60));
        console.log('✅ Data processing completed');
        console.log(`   Total movies: ${movies.length}`);
        console.log(`   Movies with IMDB ID: ${movies.filter(m => m.movie_ID).length}`);
        console.log(`   Movies without IMDB ID: ${movies.filter(m => !m.movie_ID).length}`);
        console.log('='.repeat(60));
        
    } catch (error) {
        console.error('Error in main function:', error.message);
    } finally {
        // Always close the MongoDB connection when done
        await closeMongoDBConnection();
    }
}

// Run the script
main();
