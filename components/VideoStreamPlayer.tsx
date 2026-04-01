"use client";

import { useEffect, useRef, useState } from "react";

export type VideoStreamPlayerProps = {
  src?: string;
  isLive?: boolean;
  onFrame?: (canvas: HTMLCanvasElement) => void;
};

export function VideoStreamPlayer({ src, isLive = false, onFrame }: VideoStreamPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);

  // Default test video if none provided
  const videoSrc = src || "https://assets.mixkit.co/videos/preview/mixkit-man-working-on-his-laptop-in-a-living-room-4851-large.mp4";

  useEffect(() => {
    if (!videoRef.current) return;
    
    const video = videoRef.current;
    
    const handlePlay = () => {
      if (!onFrame || !canvasRef.current) return;
      
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      
      const renderFrame = () => {
        if (video.paused || video.ended) return;
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          onFrame(canvas);
        }
        requestAnimationFrame(renderFrame);
      };
      
      renderFrame();
    };

    video.addEventListener("play", handlePlay);
    return () => video.removeEventListener("play", handlePlay);
  }, [onFrame]);

  return (
    <div className="relative w-full aspect-video rounded-lg overflow-hidden bg-black border border-white/10 group">
      {isLive && (
        <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5 px-2 py-1 rounded bg-red-600/90 text-[10px] font-bold text-white uppercase tracking-wider animate-pulse">
          <span className="w-1.5 h-1.5 rounded-full bg-white"></span>
          Live Ingest
        </div>
      )}
      
      <video
        ref={videoRef}
        src={videoSrc}
        className="w-full h-full object-cover"
        autoPlay
        muted
        loop
        playsInline
        onError={() => setError("Failed to load video stream")}
      />
      
      <canvas ref={canvasRef} className="hidden" width={640} height={360} />
      
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/90 text-xs text-red-400">
          {error}
        </div>
      )}

      <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
        <p className="text-[10px] text-zinc-300 font-mono truncate">
          {isLive ? "Proprietary ONVIF/RTSP Stream" : `Source: ${videoSrc}`}
        </p>
      </div>
    </div>
  );
}
