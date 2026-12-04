import { adaptiveRecipe, recipes, type Adjust, type Recipe } from '../domain/film';
import { darkroomActive, readDarkroom, type Darkroom } from '../domain/darkroom';
import { checkPhotoFile } from './photo-file';

export type ProjectGrade = {
  recipeId: string;
  adjustment: Adjust;
  darkroom?: Darkroom;
  adaptive?: Pick<Recipe, 'name' | 'en' | 'contrast' | 'saturation' | 'warmth' | 'split' | 'lift'>;
};
export type EditHistory = { past: ProjectGrade[]; future: ProjectGrade[] };
export type Project = {
  id: string;
  title: string;
  sourceName: string;
  sceneId?: string;
  modifiedAt: number;
  grade: ProjectGrade;
  history: EditHistory;
  snapshots: { name: string; grade: ProjectGrade }[];
};

export const emptyHistory: EditHistory = { past: [], future: [] };
const historyLimit = 24;
const snapshotLimit = 20;
const backupLimit = 36 * 1024 * 1024;
const projectLimit = 100;

export function gradeOf(recipe: Recipe, adjustment: Adjust, darkroom?:Darkroom): ProjectGrade {
  return { recipeId: recipe.id, adjustment, ...(darkroomActive(darkroom)?{darkroom}:{}), ...(recipe.id === adaptiveRecipe.id ? { adaptive: {
    name: recipe.name, en: recipe.en, contrast: recipe.contrast, saturation: recipe.saturation,
    warmth: recipe.warmth, split: recipe.split, lift: recipe.lift,
  } } : {}) };
}

export function recipeOf(grade: ProjectGrade): Recipe | undefined {
  if (grade.recipeId === adaptiveRecipe.id) return { ...adaptiveRecipe, ...grade.adaptive };
  return recipes.find(recipe => recipe.id === grade.recipeId);
}

export function sameGrade(a: ProjectGrade, b: ProjectGrade) {
  return a.recipeId === b.recipeId && a.adjustment.exposure === b.adjustment.exposure
    && a.adjustment.strength === b.adjustment.strength && a.adjustment.temp === b.adjustment.temp
    && JSON.stringify(a.darkroom) === JSON.stringify(b.darkroom)
    && JSON.stringify(a.adaptive) === JSON.stringify(b.adaptive);
}

export function remember(history: EditHistory, previous: ProjectGrade, coalesce: boolean): EditHistory {
  return {
    past: coalesce ? history.past : [...history.past, previous].slice(-historyLimit),
    future: [],
  };
}

export function moveHistory(history: EditHistory, current: ProjectGrade, direction: 'undo' | 'redo') {
  const list = direction === 'undo' ? history.past : history.future;
  if (!list.length) return null;
  return direction === 'undo'
    ? { grade: list[list.length - 1], history: { past: list.slice(0, -1), future: [...history.future, current] } }
    : { grade: list[list.length - 1], history: { past: [...history.past, current].slice(-historyLimit), future: list.slice(0, -1) } };
}

export function newProject(file: File, grade: ProjectGrade, sceneId?: string): Project {
  return {
    id: crypto.randomUUID(), sourceName: file.name, title: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || '未命名项目',
    modifiedAt: Date.now(), grade, sceneId, history: emptyHistory, snapshots: [],
  };
}

function openProjects() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('luma-studio-projects', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' });
      request.result.createObjectStore('images');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('请关闭其他工作台标签页后重试。'));
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

async function transaction<T>(names: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T> | undefined) {
  const database = await openProjects();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = database.transaction(names, mode);
      const request = run(tx);
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error ?? new Error('无法写入本机项目。'));
    });
  } finally {
    database.close();
  }
}

export async function listProjects() {
  const rows = await transaction<Project[]>(['projects'], 'readonly', tx => tx.objectStore('projects').getAll());
  return (rows ?? []).sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export function readProjectImage(project: Project) {
  return transaction<Blob>(['images'], 'readonly', tx => tx.objectStore('images').get(project.id))
    .then(image => image && new File([image], project.sourceName, { type: image.type }));
}

export function createProject(project: Project, file: File) {
  return transaction(['projects', 'images'], 'readwrite', tx => {
    const projects = tx.objectStore('projects');
    const count = projects.count();
    count.onsuccess = () => {
      if (count.result >= projectLimit) { tx.abort(); return; }
      projects.add(project);
      tx.objectStore('images').add(file, project.id);
    };
    return count;
  });
}

export function saveProject(project: Project) {
  return transaction(['projects'], 'readwrite', tx => {
    const store = tx.objectStore('projects');
    const request = store.get(project.id);
    request.onsuccess = () => {
      const current = request.result as Project | undefined;
      if (current && current.modifiedAt <= project.modifiedAt) store.put(project);
    };
    return request;
  });
}

export function deleteProject(id: string) {
  return transaction(['projects', 'images'], 'readwrite', tx => {
    tx.objectStore('images').delete(id);
    return tx.objectStore('projects').delete(id);
  });
}

function imageData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function exportProject(project: Project) {
  const file = await readProjectImage(project);
  if (!file) throw new Error('原图未保存在此设备。');
  return new Blob([JSON.stringify({ version: 1, project, image: await imageData(file) })], { type: 'application/json' });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function within(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function parseGrade(value: unknown): ProjectGrade | null {
  if (!isRecord(value) || typeof value.recipeId !== 'string' || !isRecord(value.adjustment)) return null;
  const { strength, exposure, temp } = value.adjustment;
  if (!within(strength, 0, 100) || !within(exposure, -1, 1) || !within(temp, -100, 100)) return null;
  const darkroom=readDarkroom(value.darkroom);
  const base = { recipeId: value.recipeId, adjustment: { strength, exposure, temp },...(darkroomActive(darkroom)?{darkroom}:{}) };
  if (!recipeOf(base)) return null;
  if (base.recipeId !== adaptiveRecipe.id || !isRecord(value.adaptive)) return base;
  const { name, en, contrast, saturation, warmth, split, lift } = value.adaptive;
  if (typeof name !== 'string' || typeof en !== 'string' || !within(contrast, -.15, .2) || !within(saturation, -.2, .2)
    || !within(warmth, -.15, .15) || !within(split, -.15, .15) || !within(lift, -.15, .15)) return base;
  return { ...base, adaptive: { name: name.slice(0, 100), en: en.slice(0, 100), contrast, saturation, warmth, split, lift } };
}

export async function readProjectBackup(backup: File) {
  if (backup.size > backupLimit) throw new Error('项目备份超过 36 MiB。');
  const data: unknown = JSON.parse(await backup.text());
  if (!isRecord(data) || data.version !== 1 || typeof data.image !== 'string' || !isRecord(data.project)) {
    throw new Error('无法读取此版本的 Luma 项目备份。');
  }
  const { title, sourceName, grade, history, snapshots, sceneId } = data.project;
  const valid = parseGrade(grade);
  const image = /^data:((?:image\/[a-z0-9+.-]+|application\/octet-stream));base64,([A-Za-z0-9+/=]+)$/.exec(data.image);
  if (!valid || !image || typeof sourceName !== 'string' || !sourceName) throw new Error('项目缺少有效的原图或编辑设置。');
  const source = new File([Uint8Array.from(atob(image[2]), character => character.charCodeAt(0))],
    sourceName.slice(0, 250), { type: image[1] });
  checkPhotoFile(source);
  const project = newProject(source, valid, typeof sceneId === 'string' && /^s[1-8]$/.test(sceneId) ? sceneId : undefined);
  const grades = (rows: unknown) => Array.isArray(rows) ? rows.slice(-historyLimit).flatMap(row => parseGrade(row) ?? []) : [];
  if (typeof title === 'string' && title.trim()) project.title = title.trim().slice(0, 100);
  if (isRecord(history)) project.history = { past: grades(history.past), future: grades(history.future) };
  if (Array.isArray(snapshots)) {
    project.snapshots = snapshots.slice(-snapshotLimit).flatMap(row => {
      if (!isRecord(row) || typeof row.name !== 'string' || !row.name.trim()) return [];
      const parsed = parseGrade(row.grade);
      return parsed ? [{ name: row.name.trim().slice(0, 100), grade: parsed }] : [];
    });
  }
  return { project, source };
}
