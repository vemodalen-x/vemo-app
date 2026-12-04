'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createProject, gradeOf, moveHistory, newProject, remember, sameGrade, saveProject, type Project, type ProjectGrade } from './project-store';
import type {Darkroom} from '../domain/darkroom';
import type { Adjust, Recipe } from '../domain/film';

export function useStudioProject(report: (message: string) => void) {
  const [project, setProject] = useState<Project | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const latest = useRef<Project | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEdit = useRef<{ group: string; time: number } | null>(null);
  const revision = useRef(0);
  const opening = useRef<Promise<unknown> | null>(null);
  const pending = useRef(false);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!pending.current || !latest.current) return;
    const value = latest.current;
    const version = revision.current;
    pending.current = false;
    const write = () => saveProject(value);
    return (opening.current ? opening.current.then(write) : write()).then(() => {
      if (revision.current === version) setSaveState('saved');
    }).catch(() => {
      if (revision.current === version) setSaveState('error');
    });
  }, []);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      void flush();
    };
  }, [flush]);

  const activate = useCallback((file: File | undefined, grade: ProjectGrade, stored?: Project, importing = false, sceneId?: string) => {
    void flush();
    const id = ++revision.current;
    lastEdit.current = null;
    opening.current = null;
    const value = file ? stored ?? newProject(file, grade, sceneId) : null;
    latest.current = value;
    setProject(value);
    if (!file || !value || (stored && !importing)) {
      setSaveState('saved');
      return;
    }
    setSaveState('saving');
    const write = createProject(value, file);
    opening.current = write;
    void write.then(() => {
      if (latest.current?.id === value.id && revision.current === id) setSaveState('saved');
    }).catch(() => {
      if (latest.current?.id === value.id) setSaveState('error');
    });
  }, [flush]);

  const revise = useCallback((edit: (value: Project) => Project) => {
    const previous = latest.current;
    if (!previous) return;
    const next = edit(previous);
    if (previous === next) return;
    const value = { ...next, modifiedAt: Math.max(Date.now(), previous.modifiedAt + 1) };
    latest.current = value;
    revision.current++;
    pending.current = true;
    setProject(value);
    setSaveState('saving');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 220);
  }, [flush]);

  const setGrade = useCallback((recipe: Recipe, adjustment: Adjust, group?: string, rememberChange = true, darkroom?:Darkroom) => {
    const grade = gradeOf(recipe, adjustment, darkroom);
    const now = Date.now();
    const coalesce = !!group && lastEdit.current?.group === group && now - lastEdit.current.time < 480;
    lastEdit.current = group ? { group, time: now } : null;
    revise(project => sameGrade(project.grade, grade) ? project : {
      ...project, grade, history: rememberChange ? remember(project.history, project.grade, coalesce) : project.history,
    });
  }, [revise]);

  const undoRedo = useCallback((direction: 'undo' | 'redo') => {
    const current = latest.current;
    if (!current) return null;
    const next = moveHistory(current.history, current.grade, direction);
    if (!next) return null;
    lastEdit.current = null;
    revise(project => ({ ...project, ...next }));
    return next.grade;
  }, [revise]);

  const snapshot = (name: string) => {
    if ((latest.current?.snapshots.length ?? 0) >= 20) {
      report('一个项目最多保存 20 个命名版本。');
      return;
    }
    revise(project => ({ ...project, snapshots: [...project.snapshots, { name, grade: project.grade }] }));
    report('当前版本已加入项目。');
  };
  const rename = (title: string) => revise(project => ({ ...project, title }));
  return { project, saveState, activate, setGrade, undoRedo, snapshot, rename, flush };
}
