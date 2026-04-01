import os
import cv2
import numpy as np
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from ultralytics import YOLOWorld
import uvicorn
import ssl

# Bypass SSL for downloads
try:
    _create_unverified_https_context = ssl._create_unverified_context
except AttributeError:
    pass
else:
    ssl._create_default_https_context = _create_unverified_https_context

app = FastAPI()

# Allow CORS for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize YOLO-World model
print("Loading YOLO-World model...")
model = YOLOWorld("yolov8s-world.pt")
# Default classes
classes = ["person", "sofa", "laptop", "cup", "chair", "potted plant", "bottle"]
model.set_classes(classes)

@app.get("/health")
async def health():
    return {"status": "ok", "engine": "YOLO-World v8s", "device": "mps" if os.uname().machine == "arm64" else "cpu"}

@app.get("/platform/tenant/flow")
async def get_flow():
    return {"yolo_default_texts": ",".join(classes)}

@app.post("/infer")
async def infer(file: UploadFile = File(...)):
    contents = await file.read()
    nparr = np.frombuffer(contents, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    
    device = 'mps' if os.uname().machine == 'arm64' else 'cpu'
    results = model.predict(img, conf=0.2, device=device, verbose=False)
    
    entities = []
    for result in results:
        boxes = result.boxes
        for i, box in enumerate(boxes):
            cls_id = int(box.cls[0])
            conf = float(box.conf[0])
            label = classes[cls_id] if cls_id < len(classes) else "object"
            xyxy = box.xyxy[0].tolist()
            
            # Map 2D box to pseudo-3D for visualization
            # In a real RAG system, this would be more complex
            img_h, img_w = img.shape[:2]
            center_x = (xyxy[0] + xyxy[2]) / 2
            center_y = (xyxy[1] + xyxy[3]) / 2
            
            # Normalized coordinates to meters (-2 to 2 range)
            pos_x = (center_x / img_w - 0.5) * 4
            pos_z = (center_y / img_h - 0.5) * 4
            pos_y = 0.5 if label == "person" else 0.2
            
            entities.append({
                "id": f"real_yolo_{i}_{label}",
                "concept": label,
                "position_m": {"x": pos_x, "y": pos_y, "z": pos_z},
                "attributes": {
                    "source": "yolo_world_real",
                    "confidence": f"{conf:.2f}",
                    "bbox": f"{xyxy}"
                }
            })
            
    return {"entities": entities}

@app.get("/scene")
async def get_scene():
    # This would normally return the persistent state
    # For now, it returns an empty scene, the /infer endpoint will be used for real-time
    return {"entities": [], "edges": [], "topology": []}

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=19080)
