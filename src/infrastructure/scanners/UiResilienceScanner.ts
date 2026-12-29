import type { Finding } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

const UI_EXTENSIONS = new Set(['.js', '.mjs', '.ts', '.jsx', '.tsx', '.vue', '.html', '.htm', '.php']);
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.ts', '.jsx', '.tsx', '.vue']);
const VIEW_EXTENSIONS = new Set(['.html', '.htm', '.jsx', '.tsx', '.vue']);
const UI_PATH_REGEX = /(?:^|\/)(?:public|views|templates|frontend|client|components|pages|ui)\//i;

const LOCAL_STORAGE_CALL_REGEX = /\blocalStorage\.(?:getItem|setItem|removeItem|clear|key)\s*\(/g;
const ARIA_MODAL_TRUE_REGEX =
  /aria-modal\s*=\s*(?:["']true["']|\{\s*true\s*\})|setAttribute\s*\(\s*["']aria-modal["']\s*,\s*["']true["']\s*\)/i;
const FOCUS_TRAP_LIB_REGEX =
  /\b(?:focus-trap|FocusTrap|useFocusTrap|FocusScope|createFocusTrap|@radix-ui\/react-dialog|@headlessui)\b/;
const TAB_KEY_REGEX = /['"]Tab['"]|keyCode\s*===?\s*9/;
const TAB_FOCUS_CONTEXT_REGEX = /\b(?:shiftKey|focusable|activeElement|firstFocusable|lastFocusable)\b/;

function isIgnoredUiFile(relativePath: string): boolean {
  const norm = relativePath.replace(/\\/g, '/');
  return (
    norm.startsWith('tests/') ||
    norm.startsWith('test/') ||
    norm.startsWith('e2e/') ||
    norm.includes('.test.') ||
    norm.includes('.spec.') ||
    norm.includes('UiResilienceScanner')
  );
}

function isApplicableUiFile(relativePath: string, content: string): boolean {
  const norm = relativePath.replace(/\\/g, '/');
  const ext = norm.slice(norm.lastIndexOf('.')).toLowerCase();
  if (VIEW_EXTENSIONS.has(ext)) return true;
  if (UI_PATH_REGEX.test(norm)) return true;
  return content.includes('localStorage.') || content.includes('aria-modal') || content.includes('document.');
}

function blankCommentsAndStrings(source: string): string {
  const chars = source.split('');
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (ch === '/' && next === '/') {
      while (i < chars.length && chars[i] !== '\n') chars[i++] = ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      chars[i++] = ' ';
      chars[i++] = ' ';
      while (i < chars.length && !(chars[i] === '*' && chars[i + 1] === '/')) {
        if (chars[i] !== '\n') chars[i] = ' ';
        i += 1;
      }
      if (i < chars.length) chars[i++] = ' ';
      if (i < chars.length) chars[i++] = ' ';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      chars[i++] = ' ';
      while (i < chars.length && chars[i] !== quote) {
        if (chars[i] === '\\' && i + 1 < chars.length) {
          if (chars[i] !== '\n') chars[i] = ' ';
          i += 1;
        }
        if (i < chars.length && chars[i] !== '\n') chars[i] = ' ';
        i += 1;
      }
      if (i < chars.length) chars[i++] = ' ';
      continue;
    }
    i += 1;
  }
  return chars.join('');
}

interface TryRange {
  readonly start: number;
  readonly end: number;
  readonly hasCatch: boolean;
}

function findMatchingBrace(masked: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < masked.length; i += 1) {
    if (masked[i] === '{') depth += 1;
    else if (masked[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function collectCatchProtectedTryRanges(masked: string): TryRange[] {
  const ranges: TryRange[] = [];
  const tryRegex = /\btry\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = tryRegex.exec(masked)) !== null) {
    const openIdx = match.index + match[0].length - 1;
    const closeIdx = findMatchingBrace(masked, openIdx);
    if (closeIdx === -1) continue;
    const afterClose = masked.slice(closeIdx + 1, closeIdx + 64);
    const hasCatch = /^\s*catch\b/.test(afterClose);
    if (hasCatch) {
      ranges.push({ start: openIdx, end: closeIdx, hasCatch });
    }
  }
  return ranges;
}

function findUnprotectedLocalStorageLines(content: string): number[] {
  const masked = blankCommentsAndStrings(content);
  const protectedRanges = collectCatchProtectedTryRanges(masked);
  const unsafeLines: number[] = [];

  LOCAL_STORAGE_CALL_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LOCAL_STORAGE_CALL_REGEX.exec(masked)) !== null) {
    const pos = match.index;
    const covered = protectedRanges.some((r) => pos > r.start && pos < r.end);
    if (!covered) {
      unsafeLines.push(lineNumberAt(content, pos));
    }
  }
  return unsafeLines;
}

function hasProjectFocusTrap(files: readonly { content: string }[]): boolean {
  const hasNativeDialogModal =
    files.some((f) => /<dialog\b/i.test(f.content) || /createElement\s*\(\s*['"]dialog['"]/i.test(f.content)) &&
    files.some((f) => /\.showModal\s*\(/.test(f.content));
  if (hasNativeDialogModal) return true;

  for (const file of files) {
    if (FOCUS_TRAP_LIB_REGEX.test(file.content)) return true;
    if (TAB_KEY_REGEX.test(file.content) && TAB_FOCUS_CONTEXT_REGEX.test(file.content)) return true;
  }
  return false;
}

function lineNumberAt(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}

export async function scanUiResilience(repoPath: string): Promise<{
  filesScanned: number;
  applicableUiFilesScanned: number;
  findings: Finding[];
}> {
  const allFiles = await walkRepoFiles(repoPath, UI_EXTENSIONS, 220);
  const files = allFiles.filter((f) => !isIgnoredUiFile(f.relativePath));
  const applicableUiFilesScanned = files.filter((f) => isApplicableUiFile(f.relativePath, f.content)).length;
  const findings: Finding[] = [];

  const projectHasFocusTrap = hasProjectFocusTrap(files);

  for (const file of files) {
    const ext = file.relativePath.slice(file.relativePath.lastIndexOf('.')).toLowerCase();

    if (SCRIPT_EXTENSIONS.has(ext) && file.content.includes('localStorage.')) {
      const unsafeLines = findUnprotectedLocalStorageLines(file.content);
      if (unsafeLines.length > 0) {
        findings.push({
          severity: 'warning',
          ruleId: 'unsafe-local-storage',
          title: 'Acceso a localStorage sin protección try/catch',
          file: file.relativePath,
          line: unsafeLines[0] ?? 1,
          reason: `Se detectaron ${unsafeLines.length} llamada(s) directa(s) a localStorage fuera de un bloque try/catch. En modo privado estricto o iframes aislados puede lanzar SecurityError y romper el render.`,
          howToFix: 'Envuelve las lecturas/escrituras de `localStorage` en un helper con `try/catch` y un fallback seguro en memoria.'
        });
      }
    }

    if (!projectHasFocusTrap) {
      const modalMatch = ARIA_MODAL_TRUE_REGEX.exec(file.content);
      if (modalMatch) {
        findings.push({
          severity: 'warning',
          ruleId: 'aria-modal-no-focus-trap',
          title: 'Modal con aria-modal="true" sin retención de foco (Tab / Shift+Tab)',
          file: file.relativePath,
          line: lineNumberAt(file.content, modalMatch.index),
          reason: 'El modal declara `aria-modal="true"`, pero no se detectó `<dialog>.showModal()` ni un manejador de teclado `Tab`/`Shift+Tab` para impedir que el foco escape al fondo (WCAG 2.1 AA).',
          howToFix: 'Utiliza `<dialog>` nativo con `.showModal()` o añade un focus trap que capture `Tab` y `Shift+Tab` dentro del modal.'
        });
      }
    }
  }

  return {
    filesScanned: files.length,
    applicableUiFilesScanned,
    findings
  };
}
