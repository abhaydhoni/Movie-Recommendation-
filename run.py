import os
import sys
import subprocess

def get_venv_python():
    """
    Returns the path to the python executable inside the virtual environment.
    """
    if sys.platform == "win32":
        return os.path.join("venv", "Scripts", "python.exe")
    else:
        return os.path.join("venv", "bin", "python")

def get_venv_pip():
    """
    Returns the path to the pip executable inside the virtual environment.
    """
    if sys.platform == "win32":
        return os.path.join("venv", "Scripts", "pip.exe")
    else:
        return os.path.join("venv", "bin", "pip")

def setup_venv():
    """
    Creates virtual environment and installs requirements if not already present.
    """
    if not os.path.exists("venv"):
        print("Creating virtual environment...")
        subprocess.run([sys.executable, "-m", "venv", "venv"], check=True)
        
    print("Installing/verifying package dependencies...")
    pip_path = get_venv_pip()
    subprocess.run([pip_path, "install", "-r", "requirements.txt"], check=True)

def run_pipeline_if_needed():
    """
    Runs data_pipeline.py if preprocessed metadata does not exist.
    """
    metadata_path = os.path.join("data", "movies_metadata.json")
    similarity_path = os.path.join("data", "similarity_lookup.json")
    
    if not os.path.exists(metadata_path) or not os.path.exists(similarity_path):
        print("\nPreprocessed data files not found. Launching data pipeline...")
        python_path = get_venv_python()
        subprocess.run([python_path, "data_pipeline.py"], check=True)
    else:
        print("\nFound preprocessed data files. Ready to run server.")

def start_server():
    """
    Starts FastAPI server via Uvicorn.
    """
    print("\n" + "="*50)
    print("Starting CineMatch Recommendations Web Server...")
    print("Open http://127.0.0.1:8000 in your web browser!")
    print("="*50 + "\n")
    
    python_path = get_venv_python()
    # Run uvicorn inside the virtual environment
    # Equivalent to: venv/Scripts/uvicorn app:app --host 127.0.0.1 --port 8000
    try:
        subprocess.run([python_path, "-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", "8000"], check=True)
    except KeyboardInterrupt:
        print("\nServer shut down by user request.")

if __name__ == "__main__":
    # Ensure current directory is correct
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    
    try:
        # Check if venv exists, if not set it up
        if not os.path.exists("venv"):
            setup_venv()
            
        run_pipeline_if_needed()
        start_server()
    except subprocess.CalledProcessError as e:
        print(f"\nError occurred during setup or execution: {e}")
        sys.exit(1)
