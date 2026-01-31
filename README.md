# Movie Website

A full-featured movie website built with Node.js, Express, MongoDB, EJS, TailwindCSS, and SplideJS.

## Features

- 🎬 **Home Page** with featured movies carousel and latest movies grid
- 🔍 **Search Functionality** - Search movies by title, description, tags, or genres
- 📁 **Category Filtering** - Browse movies by category
- 🎭 **Genre Filtering** - Browse movies by genre
- 📱 **Responsive Design** - Works on all devices
- 🎨 **Modern UI** - Beautiful dark theme with TailwindCSS
- 🎠 **SplideJS Carousel** - Smooth carousel for featured movies
- 📄 **Pagination** - Easy navigation through movie listings
- 🎯 **Movie Detail Pages** - Complete movie information with download links

## Tech Stack

- **Backend**: Node.js, Express.js
- **Database**: MongoDB
- **Template Engine**: EJS
- **Styling**: TailwindCSS
- **Carousel**: SplideJS
- **Icons**: Font Awesome

## Installation

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Set up Environment Variables**
   Create a `.env` file in the root directory:
   ```
   PORT=3000
   MONGODB_URI=mongodb://127.0.0.1:27017
   ```

3. **Make sure MongoDB is running**
   - MongoDB should be running on your local machine or update `MONGODB_URI` in `.env`

4. **Database Setup**
   - The database name is `moviesDB`
   - The collection name is `todaypkMovies`
   - Make sure your MongoDB collection has the movie documents with the structure shown in the database structure

## Running the Application

**Development Mode (with auto-reload):**
```bash
npm run dev
```

**Production Mode:**
```bash
npm start
```

The application will be available at `http://localhost:3000`

## Database Structure

Each movie document should have the following structure:

```json
{
  "movie_ID": "tt9402676",
  "title": "Movie Title",
  "description": "Movie description...",
  "imageUrl": "uploads/movie_image.webp",
  "genres": ["Action", "Thriller"],
  "category": ["Indian-Movies", "Bollywood-Movies"],
  "language": ["Hindi", "English"],
  "downloadLinks": [
    {
      "name": "720p Links [1GB]",
      "link": "https://example.com/download"
    }
  ],
  "downloadLinks1": [
    {
      "name": "1080p Links [2GB]",
      "link": "https://example.com/download"
    }
  ],
  "starring": ["Actor 1", "Actor 2"],
  "tags": ["tag1", "tag2"],
  "createdAt": "2025-11-13T07:50:04.837Z",
  "lastUpdated": "2025-11-13T07:50:04.837Z"
}
```

## Routes

- `/` - Home page with featured movies and latest movies
- `/category/:categoryName` - Movies filtered by category
- `/genre/:genreName` - Movies filtered by genre
- `/search?q=query` - Search movies
- `/movie/:movieId` - Movie detail page

## Features in Detail

### Home Page
- Featured movies carousel using SplideJS
- Latest movies grid with pagination
- Responsive design for all screen sizes

### Search
- Search across title, description, tags, and genres
- Case-insensitive search
- Pagination support

### Category & Genre Pages
- Filter movies by category or genre
- Pagination support
- Clean grid layout

### Movie Detail Page
- Full movie information
- All download links (downloadLinks and downloadLinks1)
- Related movies section
- Genre and category links

## Project Structure

```
movies/
├── server.js              # Main server file
├── package.json           # Dependencies
├── views/                 # EJS templates
│   ├── partials/
│   │   ├── header.ejs    # Header/navigation
│   │   └── footer.ejs    # Footer
│   ├── index.ejs         # Home page
│   ├── category.ejs      # Category page
│   ├── genre.ejs         # Genre page
│   ├── search.ejs        # Search results
│   ├── movie-detail.ejs  # Movie detail page
│   └── 404.ejs           # 404 error page
├── public/               # Static files (if any)
├── uploads/              # Movie images
└── README.md            # This file
```

## Notes

- Make sure the `uploads` directory exists and contains movie images
- Image URLs in the database should be relative paths like `uploads/image.webp` or absolute paths
- The application handles missing images gracefully with placeholder images

## License

ISC

