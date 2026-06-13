import os
import json
import requests
from fastapi import FastAPI, HTTPException, Response, Query
from fastapi.responses import RedirectResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import List, Optional
from dotenv import load_dotenv

# Load env variables from .env if present
load_dotenv()

# Initialize FastAPI app
app = FastAPI(
    title="Movie Recommendation System API",
    description="Backend API for content-based and personalized movie recommendations",
    version="1.0.0"
)

# Paths
DATA_DIR = "data"
METADATA_PATH = os.path.join(DATA_DIR, "movies_metadata.json")
SIMILARITY_PATH = os.path.join(DATA_DIR, "similarity_lookup.json")

# Global data holders
movies_metadata = []
movies_metadata_dict = {}  # id -> movie_metadata
similarity_lookup = {}     # id -> list of recs

def load_data():
    global movies_metadata, movies_metadata_dict, similarity_lookup
    if not os.path.exists(METADATA_PATH) or not os.path.exists(SIMILARITY_PATH):
        print("Warning: Processed data files not found. Please run data_pipeline.py first.")
        return False
    
    try:
        with open(METADATA_PATH, 'r', encoding='utf-8') as f:
            movies_metadata = json.load(f)
            # Build index dictionary
            movies_metadata_dict = {m['id']: m for m in movies_metadata}
            
        with open(SIMILARITY_PATH, 'r', encoding='utf-8') as f:
            similarity_lookup = json.load(f)
            
        print(f"Successfully loaded {len(movies_metadata)} movies.")
        return True
    except Exception as e:
        print(f"Error loading data: {e}")
        return False

# Load data on startup
load_data()

# Request model for personalized recommendations
class RatingItem(BaseModel):
    id: int
    rating: float  # 1 to 5 scale

class PersonalizedRequest(BaseModel):
    ratings: List[RatingItem]

@app.get("/api/movies")
def get_movies():
    """
    Returns lists of all movies for search autocomplete and browsing.
    """
    if not movies_metadata:
        raise HTTPException(status_code=503, detail="Movie data is not initialized. Run the data pipeline.")
    return movies_metadata

@app.get("/api/recommend/{movie_id}")
def get_recommendations(movie_id: int):
    """
    Returns content-based recommendations for a specific movie ID.
    """
    if not similarity_lookup:
        raise HTTPException(status_code=503, detail="Similarity lookup is not initialized. Run the data pipeline.")
    
    recs = similarity_lookup.get(str(movie_id))
    if not recs:
        raise HTTPException(status_code=404, detail="Movie ID not found in recommendation lookup.")
    
    # Enrich recommendations with full metadata
    enriched_recs = []
    for r in recs:
        movie_meta = movies_metadata_dict.get(r["id"])
        if movie_meta:
            meta_copy = movie_meta.copy()
            meta_copy["similarity_score"] = r["score"]
            enriched_recs.append(meta_copy)
            
    return enriched_recs

@app.post("/api/personalized")
def get_personalized_recommendations(request: PersonalizedRequest):
    """
    Recommends movies based on user ratings of specific movies.
    Applies item-based content matching by blending the recommendation lists 
    of the rated movies, weighted by the user's score.
    """
    if not similarity_lookup or not movies_metadata_dict:
        raise HTTPException(status_code=503, detail="Data is not initialized. Run the data pipeline.")
        
    ratings = request.ratings
    if not ratings:
        return []
        
    rated_ids = {r.id for r in ratings}
    candidate_scores = {}  # movie_id (int) -> score (float)
    
    for r in ratings:
        movie_id_str = str(r.id)
        rating = r.rating
        
        # Center ratings around 2.5 to distinguish positive from negative preferences
        # 5 star: +2.5
        # 3 star: +0.5
        # 1 star: -1.5
        weight = rating - 2.5
        
        recs = similarity_lookup.get(movie_id_str, [])
        for rec in recs:
            rec_id = rec["id"]
            if rec_id in rated_ids:
                continue  # skip already rated movies
                
            similarity_score = rec["score"]
            
            # Accumulate weighted similarity score
            candidate_scores[rec_id] = candidate_scores.get(rec_id, 0.0) + (similarity_score * weight)
            
    # Sort candidates by score descending
    sorted_candidates = sorted(candidate_scores.items(), key=lambda x: x[1], reverse=True)
    
    # Get metadata for top 15 recommendations
    top_candidates = sorted_candidates[:15]
    result = []
    for cid, score in top_candidates:
        # Only include positive scores (matches that user would likely enjoy)
        if score <= 0:
            continue
            
        movie_meta = movies_metadata_dict.get(cid)
        if movie_meta:
            meta_copy = movie_meta.copy()
            meta_copy["match_score"] = round(score, 4)
            result.append(meta_copy)
            
    return result

def get_gradient_colors(title):
    """
    Generates a deterministic pairs of colors based on movie title
    for a beautiful placeholder gradient.
    """
    colors = [
        ("#6a11cb", "#2575fc"), # Indigo -> Blue
        ("#ff0844", "#ffb199"), # Red -> Pink
        ("#f12711", "#f5af19"), # Orange -> Yellow
        ("#11998e", "#38ef7d"), # Green -> Teal
        ("#fc00ff", "#00dbde"), # Pink -> Cyan
        ("#8a2387", "#e94057"), # Purple -> Pink
        ("#00c6ff", "#0072ff"), # Sky -> Blue
        ("#f857a6", "#ff5858"), # Magenta -> Red
    ]
    char_sum = sum(ord(c) for c in title)
    return colors[char_sum % len(colors)]

@app.get("/api/poster/{movie_id}")
def get_movie_poster(movie_id: int, client_api_key: Optional[str] = Query(None, alias="api_key")):
    """
    Tries to retrieve the movie poster path from TMDB using:
    1. A client-provided API key (sent from UI storage)
    2. An environment variable (TMDB_API_KEY)
    If a key is found, queries TMDB and redirects to the image URL.
    If no key is found or request fails, serves a custom, beautifully stylized SVG placeholder.
    """
    api_key = client_api_key or os.getenv("TMDB_API_KEY")
    
    if api_key and api_key != "null" and api_key.strip() != "":
        try:
            url = f"https://api.themoviedb.org/3/movie/{movie_id}?api_key={api_key.strip()}&language=en-US"
            res = requests.get(url, timeout=3.0)
            if res.status_code == 200:
                data = res.json()
                poster_path = data.get("poster_path")
                if poster_path:
                    return RedirectResponse(f"https://image.tmdb.org/t/p/w500{poster_path}")
        except Exception as e:
            print(f"Error querying TMDB API for poster: {e}")
            
    # Serve customized SVG placeholder if API fails or is not provided
    movie = movies_metadata_dict.get(movie_id)
    title = movie["title"] if movie else "Movie"
    year = movie["release_year"] if movie else ""
    genres = movie["genres"] if movie else []
    genre_text = "/".join(genres[:2]) if genres else "Film"
    
    # Generate beautifully styled SVG poster fallback
    col1, col2 = get_gradient_colors(title)
    
    svg_content = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450" width="100%" height="100%">
        <defs>
            <linearGradient id="grad_{movie_id}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style="stop-color:{col1};stop-opacity:1" />
                <stop offset="100%" style="stop-color:{col2};stop-opacity:1" />
            </linearGradient>
            <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow dx="0" dy="4" stdDeviation="4" flood-opacity="0.3"/>
            </filter>
        </defs>
        <rect width="300" height="450" fill="url(#grad_{movie_id})" rx="12"/>
        
        <!-- Decorative subtle geometric accent -->
        <circle cx="150" cy="225" r="90" fill="none" stroke="white" stroke-opacity="0.1" stroke-width="2"/>
        <circle cx="150" cy="225" r="110" fill="none" stroke="white" stroke-opacity="0.05" stroke-width="1"/>
        
        <!-- App branding watermark -->
        <text x="150" y="40" fill="white" fill-opacity="0.4" font-family="'Outfit', 'Inter', sans-serif" font-size="12" font-weight="600" letter-spacing="2" text-anchor="middle">CINE匹配</text>
        
        <!-- Movie title (wrapped elegantly) -->
        <g transform="translate(150, 210)">
            <text fill="white" font-family="'Outfit', 'Inter', sans-serif" font-size="22" font-weight="700" text-anchor="middle" filter="url(#shadow)">
    """
    
    # Wrap text if long
    words = title.split(" ")
    lines = []
    current_line = ""
    for word in words:
        if len(current_line + " " + word) < 18:
            current_line += (" " if current_line else "") + word
        else:
            lines.append(current_line)
            current_line = word
    lines.append(current_line)
    
    # Slice to max 3 lines to fit nicely
    lines = lines[:3]
    y_offset = - (len(lines) - 1) * 12
    for line in lines:
        svg_content += f'<tspan x="0" dy="{y_offset if y_offset != 0 else 0}" font-weight="700">{line.replace("&", "&amp;")}</tspan>'
        y_offset = 26
        
    svg_content += f"""
            </text>
        </g>
        
        <!-- Year -->
        <rect x="110" y="270" width="80" height="24" rx="12" fill="white" fill-opacity="0.15"/>
        <text x="150" y="286" fill="white" font-family="'Outfit', 'Inter', sans-serif" font-size="12" font-weight="600" text-anchor="middle">{year}</text>
        
        <!-- Genres -->
        <text x="150" y="410" fill="white" fill-opacity="0.8" font-family="'Outfit', 'Inter', sans-serif" font-size="13" font-weight="500" text-anchor="middle">{genre_text.replace("&", "&amp;")}</text>
    </svg>"""
    
    return Response(content=svg_content, media_type="image/svg+xml")

@app.get("/api/reload")
def reload_server_data():
    """
    Force reload data files (useful after running pipeline).
    """
    success = load_data()
    if success:
        return {"status": "success", "message": f"Successfully loaded {len(movies_metadata)} movies."}
    else:
        raise HTTPException(status_code=500, detail="Failed to load processed data. Ensure files exist.")

# Mount static files (served under '/')
# Always place this AFTER API routes so that static file routing doesn't shadow api endpoints
if os.path.exists("static"):
    app.mount("/", StaticFiles(directory="static", html=True), name="static")
else:
    print("Warning: 'static' directory not found. Please create 'static' folder for frontend assets.")
