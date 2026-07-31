import { PointerEvent, useEffect, useRef } from "react";

export type CropTransform = { scale: number; offset_x: number; offset_y: number };

type Props = {
  imageUrl: string;
  width: number;
  height: number;
  value: CropTransform;
  onChange: (value: CropTransform) => void;
};

export default function TriptychCropEditor({ imageUrl, width, height, value, onChange }: Props) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const coverScale = Math.max(width / height, height / width) * 1.01;
  const maxScale = Math.max(4, coverScale * 2);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
      onChange({ ...value, scale: Math.max(.01, Math.min(maxScale, value.scale * factor)) });
    };
    frame.addEventListener("wheel", handleWheel, { passive: false });
    return () => frame.removeEventListener("wheel", handleWheel);
  }, [maxScale, onChange, value]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, offsetX: value.offset_x, offsetY: value.offset_y };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    onChange({
      ...value,
      offset_x: Math.max(-100, Math.min(100, drag.current.offsetX + (event.clientX - drag.current.x) / bounds.width * 100)),
      offset_y: Math.max(-100, Math.min(100, drag.current.offsetY + (event.clientY - drag.current.y) / bounds.height * 100))
    });
  }

  function stopDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    drag.current = null;
  }

  return (
    <div className="triptych-crop">
      <div ref={frameRef} className="triptych-crop-frame" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopDrag} onPointerCancel={stopDrag}>
        <img src={imageUrl} draggable={false} style={{ transform: `scale(${value.scale}) translate(${value.offset_x / value.scale}%, ${value.offset_y / value.scale}%)` }} />
      </div>
      <div className="triptych-crop-actions">
        <button type="button" onClick={() => onChange({ scale: 1, offset_x: 0, offset_y: 0 })}>Photo entière</button>
        <button type="button" onClick={() => onChange({ scale: coverScale, offset_x: 0, offset_y: 0 })}>Remplir</button>
        <button type="button" onClick={() => onChange({ ...value, offset_x: 0, offset_y: 0 })}>Centrer</button>
      </div>
      <label className="triptych-zoom">Zoom
        <input type="range" min=".01" max={maxScale} step=".01" value={value.scale} onChange={event => onChange({ ...value, scale: Number(event.target.value) })} />
      </label>
      <small>Molette : zoom · glisser : déplacer</small>
    </div>
  );
}
