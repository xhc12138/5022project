import os
import time
import requests
import ssl
from ultralytics import YOLOWorld

# Bypass SSL verification for model downloads
try:
    _create_unverified_https_context = ssl._create_unverified_context
except AttributeError:
    pass
else:
    ssl._create_default_https_context = _create_unverified_https_context

def download_sample_image(url, filename):
    if not os.path.exists(filename):
        print(f"Downloading sample image from {url}...")
        response = requests.get(url)
        with open(filename, 'wb') as f:
            f.write(response.content)
        print("Download complete.")

def run_test():
    # 1. Initialize model (YOLOv8s-world is a good balance for Mac)
    print("Initializing YOLO-World model...")
    model = YOLOWorld("yolov8s-world.pt") 

    # 2. Define custom classes (Open-Vocabulary)
    classes = ["person", "sofa", "laptop", "cup", "chair", "potted plant"]
    model.set_classes(classes)
    print(f"Set classes: {classes}")

    # 3. Download sample image if not exists
    # Using a reliable Unsplash image of a living room
    sample_url = "https://images.unsplash.com/photo-1583847268964-b28dc8f51f92?w=800&q=80"
    sample_img = "room_test.jpg"
    if os.path.exists(sample_img):
        os.remove(sample_img) # Redownload to be sure
    download_sample_image(sample_url, sample_img)

    # 4. Run Inference
    print("Running inference...")
    start_time = time.time()
    
    # Use 'mps' for Apple Silicon acceleration if available
    device = 'mps' if os.uname().machine == 'arm64' else 'cpu'
    print(f"Using device: {device}")
    
    results = model.predict(sample_img, conf=0.2, device=device)
    
    end_time = time.time()
    print(f"Inference took {end_time - start_time:.2f} seconds.")

    # 5. Show results
    for result in results:
        boxes = result.boxes
        for box in boxes:
            cls_id = int(box.cls[0])
            conf = float(box.conf[0])
            label = classes[cls_id]
            print(f"Detected: {label} (Conf: {conf:.2f}) at {box.xyxy[0].tolist()}")

    # Save the result image
    result.save("result.jpg")
    print("Result saved as result.jpg")

if __name__ == "__main__":
    run_test()
