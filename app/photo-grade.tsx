'use client';

import {useEffect, useRef, type CSSProperties} from 'react';
import type {Adjust, Recipe} from './film';
import {createGradePreview} from './grade-preview';

type Props = {
  source?: HTMLCanvasElement | null;
  recipe: Recipe;
  adjustment: Adjust;
  className: string;
  label: string;
  style?: CSSProperties;
  edge?: number;
  bankReady?: boolean | null;
};

export function PhotoGrade({source, recipe, adjustment, className, label, style, edge=1600, bankReady}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fallback = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createGradePreview> | null>(null);
  const redraw = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!canvas.current || !fallback.current) return;
    const surface = createGradePreview(canvas.current, fallback.current, () => redraw.current?.());
    renderer.current = surface;
    return () => {surface.dispose(); renderer.current = null;};
  }, []);
  useEffect(() => {
    if (!source) return;
    const handheld = window.matchMedia('(max-width: 760px)').matches;
    const fullScreen = edge >= 1920;
    const cpuEdge = handheld ? (fullScreen ? 840 : 480) : (fullScreen ? 1280 : 840);
    const paint = () => renderer.current?.draw(source, source.width, source.height, recipe, adjustment,
      {edge, cpuEdge, bankReady});
    redraw.current = paint;
    const frame = requestAnimationFrame(paint);
    return () => {cancelAnimationFrame(frame); redraw.current = null;};
  }, [source, recipe, adjustment, edge, bankReady]);
  return <>
    <canvas className={'preview-canvas ' + className} ref={canvas} style={style} role="img" aria-label={label} hidden/>
    <canvas className={'preview-canvas ' + className} ref={fallback} style={style} role="img" aria-label={label} hidden/>
  </>;
}
