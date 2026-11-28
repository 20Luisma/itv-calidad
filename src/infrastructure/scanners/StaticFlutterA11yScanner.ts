import type { Finding } from '../../domain/types.js';
import { walkRepoFiles } from '../fs/RepoFileWalker.js';

const DART_EXTENSIONS = new Set(['.dart']);

function lineNumberAt(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}

/**
 * Extrae el contenido de los argumentos entre paréntesis balanceados a partir del '(' inicial.
 */
function extractBalancedArgs(content: string, openParenIndex: number): string {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = openParenIndex; i < content.length; i += 1) {
    const ch = content[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) {
      continue;
    }
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return content.slice(openParenIndex + 1, i);
      }
    }
  }
  return content.slice(openParenIndex + 1, Math.min(content.length, openParenIndex + 600));
}

export async function scanStaticFlutterAccessibility(repoPath: string): Promise<{
  filesScanned: number;
  findings: Finding[];
}> {
  const candidates = await walkRepoFiles(repoPath, DART_EXTENSIONS, 200);
  const files = candidates.filter((file) => {
    const normalized = file.relativePath.replace(/\\/g, '/');
    return normalized.startsWith('lib/') || normalized === 'lib';
  });

  const findings: Finding[] = [];

  for (const file of files) {
    const content = file.content;

    // 1. IconButton sin tooltip accesible
    const iconBtnRegex = /\bIconButton\s*\(/g;
    let iconMatch: RegExpExecArray | null;
    while ((iconMatch = iconBtnRegex.exec(content)) !== null) {
      const openIdx = iconMatch.index + iconMatch[0].length - 1;
      const args = extractBalancedArgs(content, openIdx);
      if (!/\btooltip\s*:/.test(args)) {
        findings.push({
          severity: 'warning',
          title: 'IconButton sin tooltip accesible (Flutter)',
          file: file.relativePath,
          line: lineNumberAt(content, iconMatch.index),
          reason:
            'Un `IconButton` sin `tooltip` no anuncia su acción a lectores de pantalla (TalkBack / VoiceOver) ni muestra ayuda al mantener pulsado.',
          howToFix: "Añade `tooltip: 'Descripción de la acción'` al widget `IconButton`."
        });
      }
    }

    // 2. Image / Image.asset / Image.network / Image.file / Image.memory sin semanticLabel
    const imageRegex = /\bImage(?:\.(?:asset|network|file|memory))?\s*\(/g;
    let imageMatch: RegExpExecArray | null;
    while ((imageMatch = imageRegex.exec(content)) !== null) {
      const openIdx = imageMatch.index + imageMatch[0].length - 1;
      const args = extractBalancedArgs(content, openIdx);
      const hasSemanticLabel = /\bsemanticLabel\s*:/.test(args);
      const isExcluded = /\bexcludeFromSemantics\s*:\s*true\b/.test(args);
      if (!hasSemanticLabel && !isExcluded) {
        findings.push({
          severity: 'warning',
          title: 'Widget Image sin semanticLabel (Flutter)',
          file: file.relativePath,
          line: lineNumberAt(content, imageMatch.index),
          reason:
            'Una imagen sin `semanticLabel` (ni `excludeFromSemantics: true` si es decorativa) impide que TalkBack/VoiceOver describa su contenido.',
          howToFix:
            "Añade `semanticLabel: 'Descripción de la imagen'` o `excludeFromSemantics: true` si es puramente decorativa."
        });
      }
    }

    // 3. Controles interactivos personalizados (GestureDetector / InkWell con onTap) sin Semantics en el archivo
    const interactiveRegex = /\b(?:GestureDetector|InkWell)\s*\(/g;
    const hasSemanticsWidget = /\bSemantics\s*\(/.test(content);
    let interactiveMatch: RegExpExecArray | null;
    while ((interactiveMatch = interactiveRegex.exec(content)) !== null) {
      const openIdx = interactiveMatch.index + interactiveMatch[0].length - 1;
      const args = extractBalancedArgs(content, openIdx);
      if (/\bonTap\s*:/.test(args) && !hasSemanticsWidget) {
        findings.push({
          severity: 'warning',
          title: 'Control interactivo (GestureDetector/InkWell) sin widget Semantics',
          file: file.relativePath,
          line: lineNumberAt(content, interactiveMatch.index),
          reason:
            'Los controles táctiles personalizados con `onTap` sin `Semantics` pueden perder el rol de botón y etiqueta accesible en TalkBack/VoiceOver.',
          howToFix:
            "Envuelve el control en `Semantics(button: true, label: 'Descripción', child: ...)` o usa un botón semántico (`ElevatedButton`, `IconButton`)."
        });
        break;
      }
    }
  }

  return {
    filesScanned: files.length,
    findings
  };
}
