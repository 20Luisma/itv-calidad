import type { Finding } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

const UI_EXTENSIONS = new Set(['.js', '.mjs', '.ts', '.jsx', '.tsx', '.vue', '.html', '.htm', '.php']);
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.ts', '.jsx', '.tsx', '.vue']);

const LOCAL_STORAGE_CALL_REGEX = /\blocalStorage\.(?:getItem|setItem|removeItem|clear|key)\s*\(/;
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

function isCommentLine(line: string): boolean {
  return /^\s*(?:\/\/|\/\*|\*)/.test(line);
}

function countBraces(line: string): number {
  const withoutStrings = line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '');
  let delta = 0;
  for (const ch of withoutStrings) {
    if (ch === '{') delta += 1;
    else if (ch === '}') delta -= 1;
  }
  return delta;
}

function findUnprotectedLocalStorageLines(content: string): number[] {
  const lines = content.split(/\r?\n/);
  const tryDepthStack: number[] = [];
  let braceDepth = 0;
  const unsafeLines: number[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (isCommentLine(line)) continue;

    const startsTry = /\btry\s*\{/.test(line);
    const usesStorage = LOCAL_STORAGE_CALL_REGEX.test(line);

    if (usesStorage && tryDepthStack.length === 0 && !startsTry) {
      unsafeLines.push(i + 1);
    }

    const delta = countBraces(line);
    if (startsTry) {
      tryDepthStack.push(braceDepth + 1);
    }
    braceDepth = Math.max(0, braceDepth + delta);
    while (tryDepthStack.length > 0 && braceDepth < (tryDepthStack[tryDepthStack.length - 1] ?? 0)) {
      tryDepthStack.pop();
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
  findings: Finding[];
}> {
  const allFiles = await walkRepoFiles(repoPath, UI_EXTENSIONS, 220);
  const files = allFiles.filter((f) => !isIgnoredUiFile(f.relativePath));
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
    findings
  };
}
