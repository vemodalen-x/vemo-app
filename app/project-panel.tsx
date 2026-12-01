'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { deleteProject, exportProject, listProjects, readProjectBackup, readProjectImage, type Project, type ProjectGrade } from './project-store';

export function ProjectPanel({ current, open, snapshot, rename, apply, download }: {
  current: Project | null;
  open: (project: Project, file: File, importing?: boolean) => void;
  snapshot: (name: string) => void;
  rename: (name: string) => void;
  apply: (grade: ProjectGrade) => void;
  download: (blob: Blob, name: string) => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    void listProjects().then(rows => { if (active) setProjects(rows); })
      .catch(() => { if (active) setStatus('无法读取本机项目。'); });
    return () => { active = false; };
  }, [current?.id]);

  const action = async (run: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try { await run(); }
    catch (error) { setStatus(error instanceof Error ? error.message : '暂时无法处理该项目。'); }
    finally { setBusy(false); }
  };
  const naming = (event: FormEvent<HTMLFormElement>, update: (name: string) => void) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (name) update(name);
  };

  return <section className="studio-projects">
    <p>项目、原图和编辑记录保存在此浏览器。下载备份可在其他设备继续编辑。</p>
    <button className="secondary" type="button" disabled={busy} onClick={() => input.current?.click()}><Plus size={16}/>导入项目备份</button>
    <input ref={input} hidden type="file" accept=".json,application/json" onChange={event => {
      const file = event.target.files?.[0];event.target.value = '';
      if (file) void action(async () => {
        const {project, source} = await readProjectBackup(file);
        open(project, source, true);
      });
    }}/>
    {current && <div className="studio-project-current">
      <h3>当前项目</h3>
      <form onSubmit={event => naming(event, rename)}><label>项目名称<input name="name" key={current.id} defaultValue={current.title} maxLength={100} required/></label><button className="secondary">保存名称</button></form>
      <form onSubmit={event => {naming(event, snapshot);event.currentTarget.reset();}}><label>版本名称<input name="name" placeholder="例如 柔和窗光" maxLength={100} required/></label><button className="secondary">保存当前版本</button></form>
      {current.snapshots.length > 0 && <div className="studio-project-versions" aria-label="已保存版本">
        {current.snapshots.map((saved, index) => <button type="button" className="secondary" key={index} onClick={() => apply(saved.grade)}>{saved.name}</button>)}
      </div>}
    </div>}
    <h3>本机项目</h3>
    <div className="studio-project-list">{(current ? [current, ...projects.filter(row => row.id !== current.id)] : projects).map(project =>
      <div className="studio-project-row" key={project.id}>
        <div><b>{project.title}</b><small>{project.id === current?.id ? '当前编辑' : new Date(project.modifiedAt).toLocaleDateString()}</small></div>
        <button type="button" className="icon-btn" disabled={busy || project.id === current?.id} aria-label={'打开 ' + project.title} onClick={() => void action(async () => {
          const file = await readProjectImage(project);
          if (!file) throw new Error('找不到项目原图。请从备份恢复。');
          open(project, file);
        })}><FolderOpen size={16}/></button>
        <button type="button" className="icon-btn" disabled={busy} aria-label={'备份 ' + project.title} onClick={() => void action(async () =>
          download(await exportProject(project), 'Luma-' + project.title.replace(/[\\/]/g, '-') + '.json'))}><Download size={16}/></button>
        {project.id !== current?.id && <button type="button" className="icon-btn" disabled={busy} aria-label={'删除 ' + project.title} onClick={() => setConfirm(project.id)}><Trash2 size={16}/></button>}
        {confirm === project.id && <div className="studio-project-delete"><span>删除此设备上的项目？</span><button className="secondary" onClick={() => setConfirm(null)}>取消</button><button className="secondary" disabled={busy} onClick={() => void action(async () => {
          await deleteProject(project.id);
          setProjects(rows => rows.filter(row => row.id !== project.id));
          setConfirm(null);
        })}>确认删除</button></div>}
      </div>)}</div>
    {!projects.length && !current && <p>上传或拍摄照片后会自动创建项目。</p>}
    {status && <p role="status">{status}</p>}
  </section>;
}
