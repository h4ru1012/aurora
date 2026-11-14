import {
  Archive,
  File,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  Music,
  FileSpreadsheet,
  Presentation,
  FileType2,
  Layers,
} from 'lucide-react';
import { useState } from 'react';
import type { Kind } from '@/lib/api';
import { cn, extOf } from '@/lib/utils';

const STYLE: Record<Kind, string> = {
  folder: 'from-[#7C6CFF] to-[#5B4DF0]',
  image: 'from-[#EC4899] to-[#F59E0B]',
  video: 'from-[#22D3EE] to-[#3B82F6]',
  audio: 'from-[#34D399] to-[#0EA5E9]',
  pdf: 'from-[#F43F5E] to-[#BE123C]',
  text: 'from-[#94A3B8] to-[#475569]',
  doc: 'from-[#60A5FA] to-[#6366F1]',
  archive: 'from-[#F59E0B] to-[#B45309]',
  other: 'from-[#64748B] to-[#334155]',
};

function iconFor(kind: Kind, name: string) {
  const ext = extOf(name);
  switch (kind) {
    case 'folder':
      return Folder;
    case 'image':
      return ImageIcon;
    case 'video':
      return Film;
    case 'audio':
      return Music;
    case 'pdf':
      return FileType2;
    case 'text':
      return FileText;
    case 'archive':
      return Archive;
    case 'doc':
      return ext.startsWith('xls') || ext === 'numbers' ? FileSpreadsheet : ext.startsWith('ppt') || ext === 'key' ? Presentation : FileText;
    default:
      return File;
  }
}

/** Gradient chip with a type icon; optionally shows a thumbnail instead. */
export function FileIcon({
  kind,
  name,
  thumb,
  className,
  size = 'md',
}: {
  kind: Kind;
  name: string;
  thumb?: string | null;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const Icon = iconFor(kind, name);
  const dims = size === 'sm' ? 'size-8 rounded-[9px] [&_svg]:size-4' : size === 'lg' ? 'size-14 rounded-2xl [&_svg]:size-6' : 'size-10 rounded-xl [&_svg]:size-[18px]';
  if (thumb && !failed && (kind === 'image' || kind === 'video')) {
    return (
      <span className={cn('relative block shrink-0 overflow-hidden bg-white/5', dims, className)}>
        <img src={thumb} alt="" loading="lazy" decoding="async" className="size-full object-cover" onError={() => setFailed(true)} />
        {kind === 'video' && (
          <span className="absolute bottom-0.5 right-0.5 grid size-4 place-items-center rounded-[5px] bg-black/60 [&_svg]:!size-2.5">
            <Film className="text-white" />
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={cn('grid shrink-0 place-items-center bg-gradient-to-br text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]', STYLE[kind], dims, className)}>
      <Icon strokeWidth={2} />
    </span>
  );
}

export function Logo({ className, name = 'Alpha' }: { className?: string; name?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <span className="bg-logo-gradient grid size-9 place-items-center rounded-[11px] text-white shadow-[0_6px_20px_rgba(124,108,255,0.35)]">
        <Layers className="size-[19px]" strokeWidth={2.2} />
      </span>
      <span className="text-[17px] font-bold tracking-tight">{name}</span>
    </span>
  );
}

export const KIND_LABEL: Record<Kind, string> = {
  folder: '폴더',
  image: '사진',
  video: '영상',
  audio: '음악',
  pdf: 'PDF',
  text: '텍스트',
  doc: '문서',
  archive: '압축 파일',
  other: '파일',
};
