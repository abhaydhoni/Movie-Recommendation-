import os
import urllib.request
import pandas as pd
import json
import ast
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# Define URLs and file paths
SOURCES = [
    {
        "name": "yajasarora",
        "movies": "https://raw.githubusercontent.com/yajasarora/Movie-Recommendation-Model-using-NLP-Techniques/master/tmdb_5000_movies.csv",
        "credits": "https://raw.githubusercontent.com/yajasarora/Movie-Recommendation-Model-using-NLP-Techniques/master/tmdb_5000_credits.csv"
    },
    {
        "name": "Sourabh-Kumar04",
        "movies": "https://raw.githubusercontent.com/Sourabh-Kumar04/Raso-movie-recommendation/main/tmdb_5000_movies.csv",
        "credits": "https://raw.githubusercontent.com/Sourabh-Kumar04/Raso-movie-recommendation/main/tmdb_5000_credits.csv"
    },
    {
        "name": "hamzamalik22",
        "movies": "https://raw.githubusercontent.com/hamzamalik22/ai-movie-recommender/main/tmdb_5000_movies.csv",
        "credits": "https://raw.githubusercontent.com/hamzamalik22/ai-movie-recommender/main/tmdb_5000_credits.csv"
    }
]

DATA_DIR = "data"
MOVIES_PATH = os.path.join(DATA_DIR, "tmdb_5000_movies.csv")
CREDITS_PATH = os.path.join(DATA_DIR, "tmdb_5000_credits.csv")
METADATA_OUT = os.path.join(DATA_DIR, "movies_metadata.json")
SIMILARITY_OUT = os.path.join(DATA_DIR, "similarity_lookup.json")

def download_datasets():
    # If files already exist, skip download
    if os.path.exists(MOVIES_PATH) and os.path.exists(CREDITS_PATH):
        print("Dataset files already exist. Skipping download.")
        return

    print("Downloading dataset files from public mirrors...")
    for source in SOURCES:
        print(f"Trying source: {source['name']}...")
        try:
            # Create a temporary path or clean existing before download
            if os.path.exists(MOVIES_PATH):
                os.remove(MOVIES_PATH)
            if os.path.exists(CREDITS_PATH):
                os.remove(CREDITS_PATH)

            print(f"Downloading movies CSV from {source['movies']}...")
            urllib.request.urlretrieve(source['movies'], MOVIES_PATH)
            print(f"Downloading credits CSV from {source['credits']}...")
            urllib.request.urlretrieve(source['credits'], CREDITS_PATH)
            
            print(f"Successfully downloaded datasets from source {source['name']}.")
            return # Successful download
        except Exception as e:
            print(f"Failed to download from source {source['name']}: {e}")
            # Clean up partial downloads
            if os.path.exists(MOVIES_PATH):
                os.remove(MOVIES_PATH)
            if os.path.exists(CREDITS_PATH):
                os.remove(CREDITS_PATH)
            print("Trying next source...")
            
    raise RuntimeError("All public dataset mirrors failed to download. Please download tmdb_5000_movies.csv and tmdb_5000_credits.csv manually.")

def extract_features(df):
    """
    Parses JSON-like columns and combines relevant features into tags.
    """
    def convert_json_list(obj, max_items=5):
        try:
            items = ast.literal_eval(obj)
            return [x['name'].replace(" ", "").lower() for x in items[:max_items]]
        except Exception:
            return []

    def get_director(obj):
        try:
            items = ast.literal_eval(obj)
            for x in items:
                if x['job'] == 'Director':
                    return [x['name'].replace(" ", "").lower()]
            return []
        except Exception:
            return []

    print("Extracting metadata features...")
    
    # Process Genres, Keywords, Cast, and Director
    df['genres_list'] = df['genres'].apply(lambda x: convert_json_list(x, 3))
    df['keywords_list'] = df['keywords'].apply(lambda x: convert_json_list(x, 5))
    df['cast_list'] = df['cast'].apply(lambda x: convert_json_list(x, 3))
    df['director_list'] = df['crew'].apply(get_director)
    
    # Clean Overview
    df['overview_clean'] = df['overview'].fillna("").apply(lambda x: x.lower().split())
    
    # Combine everything into "tags"
    df['tags'] = df.apply(lambda r: (
        r['overview_clean'] + 
        r['genres_list'] + 
        r['keywords_list'] + 
        r['cast_list'] + 
        r['director_list']
    ), axis=1)
    
    df['tags'] = df['tags'].apply(lambda x: " ".join(x))
    
    # Clean genres/keywords display text for metadata output
    def get_clean_display_genres(obj):
        try:
            items = ast.literal_eval(obj)
            return [x['name'] for x in items]
        except Exception:
            return []
    df['genres_display'] = df['genres'].apply(get_clean_display_genres)
    
    return df

def run_pipeline():
    # Ensure data directory exists
    os.makedirs(DATA_DIR, exist_ok=True)
    
    # Download data
    download_datasets()
    
    print("Loading CSV files...")
    movies_df = pd.read_csv(MOVIES_PATH)
    credits_df = pd.read_csv(CREDITS_PATH)
    
    # Merge datasets on title
    print("Merging datasets...")
    # 'title' is in both, merge on title
    df = movies_df.merge(credits_df, on='title')
    
    # Extract features
    df = extract_features(df)
    
    # Save clean metadata JSON
    print("Saving processed metadata...")
    metadata_list = []
    for _, row in df.iterrows():
        # Get year from release date
        year = ""
        if pd.notna(row['release_date']):
            parts = str(row['release_date']).split("-")
            if len(parts) > 0:
                year = parts[0]
                
        metadata_list.append({
            "id": int(row['id']),
            "title": str(row['title']),
            "genres": row['genres_display'],
            "overview": str(row['overview']) if pd.notna(row['overview']) else "",
            "vote_average": float(row['vote_average']) if pd.notna(row['vote_average']) else 0.0,
            "vote_count": int(row['vote_count']) if pd.notna(row['vote_count']) else 0,
            "release_date": str(row['release_date']) if pd.notna(row['release_date']) else "",
            "release_year": year,
            "popularity": float(row['popularity']) if pd.notna(row['popularity']) else 0.0
        })
        
    with open(METADATA_OUT, 'w', encoding='utf-8') as f:
        json.dump(metadata_list, f, ensure_ascii=False, indent=2)
    print(f"Saved {len(metadata_list)} movie metadata items to {METADATA_OUT}")
    
    # ML Part: Cosine Similarity on Tags
    print("Vectorizing tags using CountVectorizer...")
    cv = CountVectorizer(max_features=5000, stop_words='english')
    vector = cv.fit_transform(df['tags']).toarray()
    
    print("Computing Cosine Similarity matrix...")
    similarity = cosine_similarity(vector)
    
    # Precomputing top 20 recommendations for each movie to optimize server startup and runtime performance
    print("Precomputing similarity lookup...")
    similarity_lookup = {}
    
    for idx, row in df.iterrows():
        distances = similarity[idx]
        # Sort index by similarity score, descending, skip the first one (which is the movie itself)
        movie_indices = sorted(list(enumerate(distances)), reverse=True, key=lambda x: x[1])[1:21]
        
        recs = []
        for m in movie_indices:
            recs.append({
                "id": int(df.iloc[m[0]]['id']),
                "title": str(df.iloc[m[0]]['title']),
                "score": round(float(m[1]), 4)
            })
        similarity_lookup[str(row['id'])] = recs
        
    with open(SIMILARITY_OUT, 'w', encoding='utf-8') as f:
        json.dump(similarity_lookup, f, ensure_ascii=False, indent=2)
        
    print(f"Saved similarity lookup to {SIMILARITY_OUT}")
    print("Data pipeline execution finished successfully!")

if __name__ == "__main__":
    run_pipeline()
