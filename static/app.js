// CineMatch Frontend Controller

// State Management
let allMovies = [];
let genresList = new Set();
let userRatings = {}; // tmdb_id -> rating (1-5)
let seedMovies = [];
let explorePage = 1;
const exploreLimit = 24;
let activeGenreFilter = 'all';
let activeSortFilter = 'popularity';

// DOM Elements
const searchInput = document.getElementById('movie-search');
const clearSearchBtn = document.getElementById('clear-search');
const suggestionsBox = document.getElementById('search-suggestions');
const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const closeSettingsBtn = document.getElementById('close-settings-modal');
const saveSettingsBtn = document.getElementById('save-settings-btn');
const clearSettingsBtn = document.getElementById('clear-settings-btn');
const tmdbKeyInput = document.getElementById('tmdb-api-key');

const tabButtons = document.querySelectorAll('.tab-btn');
const tabViews = document.querySelectorAll('.tab-view');

const detailsModal = document.getElementById('details-modal');
const closeDetailsBtn = document.getElementById('close-details-modal');
const detailsModalContent = document.getElementById('details-modal-content');

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    initSettings();
    fetchMoviesData();
    setupEventListeners();
});

// Settings & Local Storage
function initSettings() {
    const savedKey = localStorage.getItem('cineMatch_tmdb_key');
    if (savedKey) {
        tmdbKeyInput.value = savedKey;
    }
}

function getApiKey() {
    return localStorage.getItem('cineMatch_tmdb_key') || '';
}

// Fetch Master Movies Data
async function fetchMoviesData() {
    try {
        const response = await fetch('/api/movies');
        if (!response.ok) throw new Error('Failed to load movie library.');
        
        allMovies = await response.json();
        
        // Extract all unique genres
        allMovies.forEach(movie => {
            if (movie.genres) {
                movie.genres.forEach(g => genresList.add(g));
            }
        });
        
        populateGenreFilters();
        generateSeedMovies();
        renderExploreGrid(true);
        
        showToast(`Successfully loaded ${allMovies.length} movies!`, 'success');
    } catch (error) {
        console.error(error);
        showToast('Error loading movies metadata. Make sure the backend data pipeline has run.', 'error');
    }
}

// Populate Genre Filters in Explore Tab
function populateGenreFilters() {
    const filtersContainer = document.getElementById('genre-filters');
    const sortedGenres = Array.from(genresList).sort();
    
    sortedGenres.forEach(genre => {
        const btn = document.createElement('button');
        btn.className = 'genre-tag';
        btn.dataset.genre = genre;
        btn.textContent = genre;
        btn.addEventListener('click', () => {
            document.querySelectorAll('#genre-filters .genre-tag').forEach(tag => tag.classList.remove('active'));
            btn.classList.add('active');
            activeGenreFilter = genre;
            renderExploreGrid(true);
        });
        filtersContainer.appendChild(btn);
    });
}

// Event Listeners Setup
function setupEventListeners() {
    // Autocomplete Search Typing
    searchInput.addEventListener('input', handleSearchTyping);
    searchInput.addEventListener('focus', () => {
        if (searchInput.value.trim().length >= 2) {
            suggestionsBox.style.display = 'block';
        }
    });
    
    // Clear Search Input
    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        clearSearchBtn.style.display = 'none';
        suggestionsBox.style.display = 'none';
        searchInput.focus();
    });

    // Close suggestion box when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-container')) {
            suggestionsBox.style.display = 'none';
        }
    });

    // Quick Search links on homepage empty state
    document.querySelectorAll('.quick-search-tag').forEach(btn => {
        btn.addEventListener('click', () => {
            const movieTitle = btn.dataset.movie;
            searchInput.value = movieTitle;
            clearSearchBtn.style.display = 'flex';
            const movie = allMovies.find(m => m.title.toLowerCase() === movieTitle.toLowerCase());
            if (movie) {
                selectMovieForRecommendations(movie);
            }
        });
    });

    // Tab Switching Navigation
    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(t => t.classList.remove('active'));
            tabViews.forEach(v => v.classList.remove('active'));
            
            btn.classList.add('active');
            const targetView = document.getElementById(btn.dataset.tab);
            targetView.classList.add('active');
        });
    });

    // Settings Modal controls
    settingsBtn.addEventListener('click', () => {
        settingsModal.classList.add('active');
    });
    
    closeSettingsBtn.addEventListener('click', () => {
        settingsModal.classList.remove('active');
    });
    
    saveSettingsBtn.addEventListener('click', () => {
        const key = tmdbKeyInput.value.trim();
        localStorage.setItem('cineMatch_tmdb_key', key);
        settingsModal.classList.remove('active');
        showToast('Settings saved. Refreshing images...', 'success');
        
        // Force reload current view to fetch new posters
        if (document.getElementById('recommendation-results').style.display !== 'none') {
            const currentId = document.getElementById('selected-movie-poster').dataset.movieId;
            if (currentId) fetchRecommendations(currentId);
        }
        renderExploreGrid(true);
        renderSeedMovies();
        generatePersonalizedRecommendations();
    });
    
    clearSettingsBtn.addEventListener('click', () => {
        tmdbKeyInput.value = '';
        localStorage.removeItem('cineMatch_tmdb_key');
        showToast('API key cleared.', 'info');
    });

    // Details Modal controls
    closeDetailsBtn.addEventListener('click', () => {
        detailsModal.classList.remove('active');
    });
    
    detailsModal.addEventListener('click', (e) => {
        if (e.target === detailsModal) {
            detailsModal.classList.remove('active');
        }
    });

    // Taste Profile generation trigger
    const generateBtn = document.getElementById('generate-personalized-btn');
    generateBtn.addEventListener('click', generatePersonalizedRecommendations);

    // Shuffle seed list
    document.getElementById('refresh-seed-movies').addEventListener('click', () => {
        generateSeedMovies();
        showToast('Shuffled seed movies list.', 'info');
    });

    // Sorting Explore Tab
    document.getElementById('movie-sort').addEventListener('change', (e) => {
        activeSortFilter = e.target.value;
        renderExploreGrid(true);
    });

    // Load More button in Explore
    document.getElementById('load-more-btn').addEventListener('click', () => {
        explorePage++;
        renderExploreGrid(false);
    });
}

// Search autocomplete logic
function handleSearchTyping() {
    const query = searchInput.value.trim().toLowerCase();
    
    if (query.length < 2) {
        suggestionsBox.style.display = 'none';
        clearSearchBtn.style.display = 'none';
        return;
    }
    
    clearSearchBtn.style.display = 'flex';
    
    // Find matches (starts with prefix first, then contains substring)
    const prefixMatches = [];
    const containsMatches = [];
    
    for (let i = 0; i < allMovies.length; i++) {
        const title = allMovies[i].title.toLowerCase();
        if (title.startsWith(query)) {
            prefixMatches.push(allMovies[i]);
        } else if (title.includes(query)) {
            containsMatches.push(allMovies[i]);
        }
        
        // Cap matches total to keep UI fast
        if (prefixMatches.length >= 8) break;
    }
    
    const matches = [...prefixMatches, ...containsMatches].slice(0, 8);
    
    if (matches.length === 0) {
        suggestionsBox.innerHTML = '<div class="suggestion-item"><span class="suggestion-title">No movies found</span></div>';
    } else {
        suggestionsBox.innerHTML = '';
        matches.forEach(movie => {
            const item = document.createElement('div');
            item.className = 'suggestion-item';
            
            const genresSnippet = movie.genres ? movie.genres.slice(0, 2).join(', ') : '';
            item.innerHTML = `
                <div class="suggestion-info">
                    <span class="suggestion-title">${movie.title}</span>
                    <span class="suggestion-meta">${movie.release_year ? movie.release_year : 'N/A'} • ${genresSnippet}</span>
                </div>
                <div class="suggestion-rating">
                    <i class="fa-solid fa-star"></i>
                    <span>${movie.vote_average.toFixed(1)}</span>
                </div>
            `;
            
            item.addEventListener('click', () => {
                searchInput.value = movie.title;
                suggestionsBox.style.display = 'none';
                selectMovieForRecommendations(movie);
            });
            
            suggestionsBox.appendChild(item);
        });
    }
    suggestionsBox.style.display = 'block';
}

// Content-based recommendation selection
function selectMovieForRecommendations(movie) {
    // Switch to recommendations view tab
    document.querySelector('.tab-btn[data-tab="content-tab"]').click();
    
    // Hide empty state, show results container
    document.getElementById('no-movie-selected').style.display = 'none';
    const resultsContainer = document.getElementById('recommendation-results');
    resultsContainer.style.display = 'block';
    
    // Set banner info
    const posterImg = document.getElementById('selected-movie-poster');
    posterImg.src = `/api/poster/${movie.id}?api_key=${getApiKey()}`;
    posterImg.dataset.movieId = movie.id;
    
    document.getElementById('selected-movie-title').textContent = movie.title;
    document.getElementById('selected-movie-year').textContent = movie.release_year || 'N/A';
    document.getElementById('selected-movie-genres').textContent = movie.genres ? movie.genres.join(' / ') : '';
    document.getElementById('selected-movie-rating').textContent = movie.vote_average.toFixed(1);
    document.getElementById('selected-movie-votes').textContent = `(${movie.vote_count.toLocaleString()} votes)`;
    document.getElementById('selected-movie-overview').textContent = movie.overview || "No overview available.";
    
    // Fetch Recommendations
    fetchRecommendations(movie.id);
}

// Call backend similar movies
async function fetchRecommendations(movieId) {
    const grid = document.getElementById('similar-movies-grid');
    grid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 40px 0;">
            <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 32px; color: var(--accent-purple); margin-bottom: 15px;"></i>
            <p style="color: var(--text-secondary);">Calculating metadata similarity scores...</p>
        </div>
    `;
    
    try {
        const response = await fetch(`/api/recommend/${movieId}`);
        if (!response.ok) throw new Error('Recommendations failed.');
        
        const recommendations = await response.json();
        
        grid.innerHTML = '';
        if (recommendations.length === 0) {
            grid.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: var(--text-secondary);">No similar movies found.</p>';
            return;
        }
        
        recommendations.forEach(rec => {
            const card = createMovieCard(rec, true);
            grid.appendChild(card);
        });
    } catch (error) {
        console.error(error);
        grid.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: #ff5252;">Failed to load recommendations.</p>';
    }
}

// Generate Taste Profile Seed Movies
function generateSeedMovies() {
    // Pick popular, highly-voted movies so the user is likely to know them
    // Filter movies with high popularity and vote counts
    const popularMovies = allMovies.filter(m => m.popularity > 25 && m.vote_count > 1000);
    
    // Shuffle and pick 6
    const shuffled = [...popularMovies].sort(() => 0.5 - Math.random());
    seedMovies = shuffled.slice(0, 6);
    
    renderSeedMovies();
}

function renderSeedMovies() {
    const list = document.getElementById('seed-movies-list');
    list.innerHTML = '';
    
    seedMovies.forEach(movie => {
        const item = document.createElement('div');
        item.className = 'seed-item';
        
        const genresSnippet = movie.genres ? movie.genres.slice(0, 2).join(', ') : 'Movie';
        const posterUrl = `/api/poster/${movie.id}?api_key=${getApiKey()}`;
        
        item.innerHTML = `
            <div class="seed-poster">
                <img src="${posterUrl}" alt="${movie.title}" loading="lazy">
            </div>
            <div class="seed-info">
                <h4 class="seed-title">${movie.title}</h4>
                <p class="seed-genres">${movie.release_year} • ${genresSnippet}</p>
                <div class="star-rating" data-movie-id="${movie.id}">
                    <i class="fa-regular fa-star" data-value="1"></i>
                    <i class="fa-regular fa-star" data-value="2"></i>
                    <i class="fa-regular fa-star" data-value="3"></i>
                    <i class="fa-regular fa-star" data-value="4"></i>
                    <i class="fa-regular fa-star" data-value="5"></i>
                </div>
            </div>
        `;
        
        // Add star rating interactive listeners
        const stars = item.querySelectorAll('.star-rating i');
        stars.forEach(star => {
            // Hover effect
            star.addEventListener('mouseenter', () => {
                const val = parseInt(star.dataset.value);
                stars.forEach((s, idx) => {
                    if (idx < val) {
                        s.classList.replace('fa-regular', 'fa-solid');
                        s.classList.add('hovered');
                    }
                });
            });
            
            star.addEventListener('mouseleave', () => {
                stars.forEach((s) => {
                    s.classList.remove('hovered');
                    const rating = userRatings[movie.id] || 0;
                    if (parseInt(s.dataset.value) > rating) {
                        s.classList.replace('fa-solid', 'fa-regular');
                    }
                });
            });
            
            // Selection click
            star.addEventListener('click', () => {
                const val = parseInt(star.dataset.value);
                userRatings[movie.id] = val;
                
                stars.forEach((s, idx) => {
                    if (idx < val) {
                        s.classList.replace('fa-regular', 'fa-solid');
                        s.classList.add('selected');
                    } else {
                        s.classList.replace('fa-solid', 'fa-regular');
                        s.classList.remove('selected');
                    }
                });
                
                updateTasteProgress();
            });
        });
        
        // Restore previous ratings if they exist
        if (userRatings[movie.id]) {
            const val = userRatings[movie.id];
            stars.forEach((s, idx) => {
                if (idx < val) {
                    s.classList.replace('fa-regular', 'fa-solid');
                    s.classList.add('selected');
                }
            });
        }
        
        list.appendChild(item);
    });
}

// Update seed rating metrics
function updateTasteProgress() {
    const ratedCount = Object.keys(userRatings).length;
    const counter = document.getElementById('seed-rating-counter');
    counter.textContent = `${ratedCount} rated`;
    
    const generateBtn = document.getElementById('generate-personalized-btn');
    if (ratedCount >= 3) {
        counter.style.color = '#4caf50';
        generateBtn.disabled = false;
    } else {
        counter.style.color = 'var(--accent-purple)';
        generateBtn.disabled = true;
    }
}

// Generate Personalized Recommendations
async function generatePersonalizedRecommendations() {
    const ratedCount = Object.keys(userRatings).length;
    if (ratedCount < 3) {
        showToast('Please rate at least 3 movies first.', 'info');
        return;
    }
    
    const emptyState = document.getElementById('personalized-empty-state');
    const grid = document.getElementById('personalized-movies-grid');
    
    emptyState.style.display = 'none';
    grid.style.display = 'grid';
    
    grid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 40px 0;">
            <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 32px; color: var(--accent-pink); margin-bottom: 15px;"></i>
            <p style="color: var(--text-secondary);">Blending taste profiles and ranking candidates...</p>
        </div>
    `;
    
    const ratingList = Object.entries(userRatings).map(([id, rating]) => ({
        id: parseInt(id),
        rating: parseFloat(rating)
    }));
    
    try {
        const response = await fetch('/api/personalized', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ratings: ratingList })
        });
        
        if (!response.ok) throw new Error('Personalized recommendations failed.');
        
        const recommendations = await response.json();
        
        grid.innerHTML = '';
        if (recommendations.length === 0) {
            grid.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: var(--text-secondary);">Could not generate custom matches. Try rating more movies higher (4-5 stars).</p>';
            return;
        }
        
        recommendations.forEach(rec => {
            const card = createMovieCard(rec, false, true);
            grid.appendChild(card);
        });
        
        showToast('Personalized feed generated!', 'success');
    } catch (error) {
        console.error(error);
        grid.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: #ff5252;">Failed to load taste profile matches.</p>';
    }
}

// Render Explore Grid
function renderExploreGrid(reset = true) {
    const grid = document.getElementById('explore-movies-grid');
    const loadMoreBtn = document.getElementById('load-more-btn');
    
    if (reset) {
        grid.innerHTML = '';
        explorePage = 1;
        loadMoreBtn.style.display = 'block';
    }
    
    // Filter movies
    let filtered = allMovies;
    if (activeGenreFilter !== 'all') {
        filtered = allMovies.filter(m => m.genres && m.genres.includes(activeGenreFilter));
    }
    
    // Sort movies
    const sorted = [...filtered].sort((a, b) => {
        if (activeSortFilter === 'popularity') {
            return b.popularity - a.popularity;
        } else if (activeSortFilter === 'rating') {
            return b.vote_average - a.vote_average;
        } else if (activeSortFilter === 'release_year') {
            const yearA = parseInt(a.release_year) || 0;
            const yearB = parseInt(b.release_year) || 0;
            return yearB - yearA;
        } else if (activeSortFilter === 'title') {
            return a.title.localeCompare(b.title);
        }
        return 0;
    });
    
    // Paginate
    const startIdx = (explorePage - 1) * exploreLimit;
    const endIdx = startIdx + exploreLimit;
    const pageItems = sorted.slice(startIdx, endIdx);
    
    if (pageItems.length === 0 && reset) {
        grid.innerHTML = '<p style="grid-column:1/-1; text-align:center; padding: 40px; color: var(--text-secondary);">No movies match the filter.</p>';
        loadMoreBtn.style.display = 'none';
        return;
    }
    
    pageItems.forEach(movie => {
        const card = createMovieCard(movie, false);
        grid.appendChild(card);
    });
    
    // Hide Load More if we hit the end
    if (endIdx >= sorted.length) {
        loadMoreBtn.style.display = 'none';
    } else {
        loadMoreBtn.style.display = 'block';
    }
}

// Helper to Create Movie Card DOM Element
function createMovieCard(movie, showSimScore = false, showMatchScore = false) {
    const card = document.createElement('div');
    card.className = 'movie-card';
    
    const posterUrl = `/api/poster/${movie.id}?api_key=${getApiKey()}`;
    const year = movie.release_year ? movie.release_year : 'N/A';
    
    let badgeHtml = '';
    if (showSimScore && movie.similarity_score !== undefined) {
        badgeHtml = `<span class="card-similarity">${Math.round(movie.similarity_score * 100)}% Match</span>`;
    } else if (showMatchScore && movie.match_score !== undefined) {
        // match score is scaled, display as customized match rating
        badgeHtml = `<span class="card-similarity" style="background:var(--accent-gradient);"><i class="fa-solid fa-circle-check"></i> Recommended</span>`;
    }
    
    card.innerHTML = `
        ${badgeHtml}
        <div class="card-poster-wrapper">
            <img src="${posterUrl}" alt="${movie.title}" loading="lazy">
            <div class="card-overlay">
                <button class="btn btn-primary btn-sm" style="font-size:12px; padding: 6px 12px; border-radius:12px; align-self:center; margin-bottom: 20px;">
                    <i class="fa-solid fa-circle-info"></i> More Details
                </button>
            </div>
        </div>
        <div class="card-info">
            <h4 class="card-title" title="${movie.title}">${movie.title}</h4>
            <div class="card-meta">
                <span>${year}</span>
                <span class="card-rating">
                    <i class="fa-solid fa-star"></i>
                    <span>${movie.vote_average.toFixed(1)}</span>
                </span>
            </div>
        </div>
    `;
    
    // Card Click -> Opens Details Modal
    card.addEventListener('click', () => {
        openMovieDetails(movie);
    });
    
    return card;
}

// Open details Modal and inject data
function openMovieDetails(movie) {
    detailsModalContent.innerHTML = `
        <div class="modal-backdrop-banner" style="background-image: linear-gradient(to bottom, rgba(13,18,37,0.3) 0%, var(--bg-secondary) 100%), url('/api/poster/${movie.id}?api_key=${getApiKey()}')">
            <div class="backdrop-overlay"></div>
        </div>
        <div class="modal-movie-body">
            <div class="modal-poster-side">
                <img src="/api/poster/${movie.id}?api_key=${getApiKey()}" alt="${movie.title}">
            </div>
            <div class="modal-info-side">
                <span class="badge">${movie.release_year || 'N/A'}</span>
                <h2>${movie.title}</h2>
                <div class="modal-meta-row">
                    <div class="rating-display">
                        <i class="fa-solid fa-star star-filled"></i>
                        <span>${movie.vote_average.toFixed(1)}</span>
                        <span class="rating-count">(${movie.vote_count.toLocaleString()} votes)</span>
                    </div>
                    <span class="badge" style="background: rgba(124, 77, 255, 0.15); border-color: var(--accent-purple); color: white;">Popularity: ${Math.round(movie.popularity)}</span>
                </div>
                
                <p class="modal-overview-text">${movie.overview || 'No description available for this movie.'}</p>
                
                <div class="info-grid-table">
                    <div class="info-grid-row">
                        <div class="info-label">Genres</div>
                        <div class="info-value">${movie.genres ? movie.genres.join(', ') : 'N/A'}</div>
                    </div>
                    <div class="info-grid-row">
                        <div class="info-label">Release Date</div>
                        <div class="info-value">${movie.release_date || 'N/A'}</div>
                    </div>
                </div>
                
                <button class="btn btn-primary" id="recommend-from-modal" style="margin-top: 15px;">
                    <i class="fa-solid fa-wand-magic-sparkles"></i> Find Similar Movies
                </button>
            </div>
        </div>
    `;
    
    // Add action to modal button
    document.getElementById('recommend-from-modal').addEventListener('click', () => {
        detailsModal.classList.remove('active');
        searchInput.value = movie.title;
        clearSearchBtn.style.display = 'flex';
        selectMovieForRecommendations(movie);
    });
    
    detailsModal.classList.add('active');
}

// Custom Toast System
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let iconClass = 'fa-circle-info';
    if (type === 'success') iconClass = 'fa-circle-check';
    if (type === 'error') iconClass = 'fa-circle-exclamation';
    
    toast.innerHTML = `
        <i class="fa-solid ${iconClass}"></i>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Transition out
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(20px)';
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 4000);
}
