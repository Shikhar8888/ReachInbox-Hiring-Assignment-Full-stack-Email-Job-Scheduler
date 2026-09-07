import { RefObject } from 'react';
import {
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignCenter,
  AlignJustify,
  ListOrdered,
  List,
  Indent,
  Outdent,
  Quote,
} from 'lucide-react';

interface Props {
  editorRef: RefObject<HTMLDivElement>;
}

function ToolbarButton({
  onClick,
  title,
  children,
}: {
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      // Preserve the editor's text selection - without this, clicking a
      // toolbar button steals focus before execCommand can see what's selected.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="rounded p-1.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800"
    >
      {children}
    </button>
  );
}

/**
 * A lightweight rich-text toolbar over document.execCommand. It's a
 * deprecated API, but for a scoped compose box like this it still works
 * reliably across evergreen browsers and avoids pulling in a full editor
 * framework for what the assignment needs.
 */
export function RichTextToolbar({ editorRef }: Props) {
  function exec(cmd: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
  }

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-gray-50 px-2 py-1.5">
      <ToolbarButton title="Undo" onClick={() => exec('undo')}>
        <Undo2 size={15} />
      </ToolbarButton>
      <ToolbarButton title="Redo" onClick={() => exec('redo')}>
        <Redo2 size={15} />
      </ToolbarButton>

      <select
        onMouseDown={(e) => e.stopPropagation()}
        onChange={(e) => exec('fontSize', e.target.value)}
        defaultValue="3"
        title="Font size"
        className="mx-1 rounded border-none bg-transparent text-xs text-gray-500 hover:bg-gray-200 focus:outline-none"
      >
        <option value="2">Small</option>
        <option value="3">Normal</option>
        <option value="5">Large</option>
        <option value="7">Huge</option>
      </select>

      <div className="mx-1 h-4 w-px bg-gray-300" />
      <ToolbarButton title="Bold" onClick={() => exec('bold')}>
        <Bold size={15} />
      </ToolbarButton>
      <ToolbarButton title="Italic" onClick={() => exec('italic')}>
        <Italic size={15} />
      </ToolbarButton>
      <ToolbarButton title="Underline" onClick={() => exec('underline')}>
        <Underline size={15} />
      </ToolbarButton>
      <ToolbarButton title="Strikethrough" onClick={() => exec('strikeThrough')}>
        <Strikethrough size={15} />
      </ToolbarButton>

      <div className="mx-1 h-4 w-px bg-gray-300" />
      <ToolbarButton title="Align center" onClick={() => exec('justifyCenter')}>
        <AlignCenter size={15} />
      </ToolbarButton>
      <ToolbarButton title="Justify" onClick={() => exec('justifyFull')}>
        <AlignJustify size={15} />
      </ToolbarButton>

      <div className="mx-1 h-4 w-px bg-gray-300" />
      <ToolbarButton title="Numbered list" onClick={() => exec('insertOrderedList')}>
        <ListOrdered size={15} />
      </ToolbarButton>
      <ToolbarButton title="Bulleted list" onClick={() => exec('insertUnorderedList')}>
        <List size={15} />
      </ToolbarButton>
      <ToolbarButton title="Indent" onClick={() => exec('indent')}>
        <Indent size={15} />
      </ToolbarButton>
      <ToolbarButton title="Outdent" onClick={() => exec('outdent')}>
        <Outdent size={15} />
      </ToolbarButton>
      <ToolbarButton title="Quote" onClick={() => exec('formatBlock', 'blockquote')}>
        <Quote size={15} />
      </ToolbarButton>
    </div>
  );
}
