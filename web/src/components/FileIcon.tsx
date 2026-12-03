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

// Every type is a shade of the brand colour (#5A4FCF), nudged in hue so types stay tellable apart.
const STYLE: Record<Kind, string> = {
  folder: 'from-[#7D74E6] to-[#4A40C0]',
  image: 'from-[#9C74E4] to-[#6A48C8]',
  video: 'from-[#6F8DF0] to-[#4D52C9]',
  audio: 'from-[#83A2F2] to-[#5A6BD3]',
  pdf: 'from-[#B072DC] to-[#7A42BF]',
  text: 'from-[#8E8BBE] to-[#58548A]',
  doc: 'from-[#7598F2] to-[#4C60CB]',
  archive: 'from-[#A585DA] to-[#6748AE]',
  other: 'from-[#7D7A9F] to-[#4B4869]',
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
        <img src={thumb} alt="" loading="lazy" decoding="async" className="img-in size-full object-cover" onLoad={(e) => (e.currentTarget.dataset.loaded = '')} onError={() => setFailed(true)} />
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

export function Logo({ className, name = 'Aurora' }: { className?: string; name?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <span className="bg-logo-gradient grid size-9 place-items-center rounded-[11px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_6px_20px_rgba(90,79,207,0.5)] transition-[rotate,scale] duration-500 ease-[var(--ease-spring)] hover:-rotate-12 hover:scale-110">
        <Layers className="size-[19px]" strokeWidth={2.2} />
      </span>
      <span className="text-shine text-[17px] font-bold tracking-tight">{name}</span>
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
