import path from 'node:path';
import type { Finding } from '../../domain/types.js';
import { walkRepoFiles, type ScannedFile } from '../fs/RepoFileWalker.js';

const CODE_AND_VIEW_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.php',
  '.jsx',
  '.tsx',
  '.vue',
  '.svelte',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.mts',
  '.py',
  '.json'
]);

const VIEW_EXTENSIONS = new Set(['.html', '.htm', '.php', '.jsx', '.tsx', '.vue', '.svelte']);

const TEST_OR_FIXTURE_PATH =
  /(^|[\\/])(tests?|__tests__|spec|specs|e2e|fixtures?|mocks?|examples?)([\\/]|$)|\.(test|spec)\.[^.]+$|EuComplianceScanner\.(ts|js)$/i;

const TRACKER_PATTERNS: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> = [
  { label: 'Google Analytics / Tag Manager', regex: /googletagmanager\.com|\bgtag\s*\(/i },
  { label: 'Meta Pixel', regex: /connect\.facebook\.net|\bfbq\s*\(/i },
  { label: 'Hotjar', regex: /static\.hotjar\.com|\bhj\s*\(\s*['"]identify/i },
  { label: 'Microsoft Clarity', regex: /clarity\.ms\/tag/i },
  { label: 'Mixpanel', regex: /cdn\.mxpnl\.com|\bmixpanel\.init\s*\(/i }
];

const CMP_CONSENT_REGEX =
  /cookieconsent|klaro|onetrust|cookiebot|axeptio|complianz|tarteaucitron|didomi|cookie-?banner|consent-?banner|cookieBanner|consentManager|gtag\s*\(\s*['"]consent['"]/i;

const PII_INPUT_REGEX =
  /(<input[^>]+(?:type\s*=\s*["'](?:email|tel)["']|name\s*=\s*["'](?:email|correo|telefono|teléfono|phone|dni|nif|nie)["'])|autocomplete\s*=\s*["'](?:email|tel)["'])/i;

const PRIVACY_CONSENT_REGEX =
  /privacidad|privacy|pol[ií]tica|rgpd|gdpr|lopd|consentimiento|consent|acept[oa]\s+la\s+pol[ií]tica/i;

const AI_SDK_PATTERNS: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> = [
  { label: 'OpenAI SDK/API', regex: /["']openai["']|api\.openai\.com/i },
  { label: 'Anthropic SDK/API', regex: /["']@anthropic-ai\/sdk["']|api\.anthropic\.com/i },
  { label: 'Google Gemini SDK', regex: /["']@google\/(?:genai|generative-ai)["']/i },
  { label: 'DeepSeek API', regex: /api\.deepseek\.com/i },
  { label: 'LangChain', regex: /["'](?:@langchain\/core|langchain)["']/i }
];

const AI_TRANSPARENCY_REGEX =
  /asistid[oa]\s+por\s+ia|generad[oa]\s+por\s+ia|inteligencia\s+artificial|ai-?generated|powered\s+by\s+ai|ai\s+assistant|transparencia\s+ia|eu\s+ai\s+act/i;

const PAYMENT_PATTERNS: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> = [
  { label: 'Stripe', regex: /js\.stripe\.com|checkout\.stripe\.com|["']stripe["']|["']@stripe\/stripe-js["']/i },
  { label: 'PayPal', regex: /paypal\.com\/sdk|["']@paypal\/checkout-server-sdk["']/i },
  { label: 'Redsys', regex: /sis\.redsys\.es|sis-t\.redsys\.es|["']redsys-easy["']/i }
];

const LEGAL_NOTICE_REGEX =
  /aviso\s+legal|aviso-legal|legal-notice|t[eé]rminos\s+y\s+condiciones|terms\s+of\s+service|condiciones\s+generales|lssi/i;

export interface EuComplianceScanResult {
  readonly filesScanned: number;
  readonly findings: readonly Finding[];
  readonly disclaimer: string;
}

const DISCLAIMER =
  'Perfil Compliance UE (--compliance eu): diagnóstico técnico orientativo en código (RGPD · EU AI Act · LSSI-CE · EAA vía Estación 6 WCAG). No sustituye asesoría ni auditoría legal.';

function isViewFile(file: ScannedFile): boolean {
  return VIEW_EXTENSIONS.has(path.extname(file.relativePath).toLowerCase());
}

function findFirstLine(content: string, regex: RegExp): number | undefined {
  const match = regex.exec(content);
  if (!match || match.index === undefined) return undefined;
  return content.slice(0, match.index).split('\n').length;
}

export async function scanEuCompliance(repoPath: string): Promise<EuComplianceScanResult> {
  const allFiles = await walkRepoFiles(repoPath, CODE_AND_VIEW_EXTENSIONS, 400);
  const files = allFiles.filter((f) => !TEST_OR_FIXTURE_PATH.test(f.relativePath));
  const viewFiles = files.filter(isViewFile);
  const findings: Finding[] = [];

  const combinedViewsText = viewFiles.map((f) => f.content).join('\n');
  const hasCmpInRepo = files.some((f) => CMP_CONSENT_REGEX.test(f.content));

  // 1. RGPD / ePrivacy — Trackers de terceros sin gestor de consentimiento (CMP)
  if (!hasCmpInRepo) {
    const trackerHits: Array<{ label: string; file: string; line?: number }> = [];
    for (const file of files) {
      if (path.basename(file.relativePath) === 'package-lock.json') continue;
      for (const pattern of TRACKER_PATTERNS) {
        if (pattern.regex.test(file.content)) {
          const line = findFirstLine(file.content, pattern.regex);
          trackerHits.push({
            label: pattern.label,
            file: file.relativePath,
            ...(line ? { line } : {})
          });
          break;
        }
      }
      if (trackerHits.length >= 3) break;
    }

    for (const hit of trackerHits) {
      findings.push({
        severity: 'warning',
        title: `[RGPD / ePrivacy] Script de analítica/tracking (${hit.label}) sin gestor de consentimiento detectado`,
        file: hit.file,
        ...(hit.line ? { line: hit.line } : {}),
        reason:
          'Se detectó analítica o seguimiento de terceros sin evidencia en el repositorio de un gestor de consentimiento (CMP) o modo consentimiento previo.',
        howToFix:
          'Bloquea la carga de cookies no esenciales hasta obtener consentimiento explícito del usuario (por ejemplo con Klaro, CookieConsent o Google Consent Mode v2).'
      });
    }
  }

  // 2. RGPD — Formularios con campos PII sin referencia a política de privacidad / consentimiento
  let piiFormFindings = 0;
  for (const view of viewFiles) {
    if (piiFormFindings >= 3) break;
    if (!/<form\b/i.test(view.content)) continue;
    if (!PII_INPUT_REGEX.test(view.content)) continue;
    if (PRIVACY_CONSENT_REGEX.test(view.content)) continue;

    const line = findFirstLine(view.content, /<form\b/i);
    findings.push({
      severity: 'warning',
      title: '[RGPD] Formulario con datos personales sin referencia visible a política de privacidad o consentimiento',
      file: view.relativePath,
      ...(line ? { line } : {}),
      reason:
        'El formulario recoge campos personales (email, teléfono o DNI/NIF) y no se detectó enlace a política de privacidad ni casilla de consentimiento en la vista.',
      howToFix:
        'Añade la primera capa informativa RGPD (responsable, finalidad, enlace a Política de Privacidad) y consentimiento explícito cuando aplique.'
    });
    piiFormFindings += 1;
  }

  // 3. EU AI Act — Uso de SDKs/APIs de IA en apps con interfaz web sin aviso de transparencia
  if (viewFiles.length > 0 && !AI_TRANSPARENCY_REGEX.test(combinedViewsText)) {
    let aiHit: { label: string; file: string; line?: number } | undefined;
    for (const file of files) {
      if (path.basename(file.relativePath) === 'package-lock.json') continue;
      for (const pattern of AI_SDK_PATTERNS) {
        if (pattern.regex.test(file.content)) {
          const line = findFirstLine(file.content, pattern.regex);
          aiHit = {
            label: pattern.label,
            file: file.relativePath,
            ...(line ? { line } : {})
          };
          break;
        }
      }
      if (aiHit) break;
    }

    if (aiHit) {
      findings.push({
        severity: 'warning',
        title: `[EU AI Act] Integración de IA (${aiHit.label}) sin aviso visible de transparencia en vistas`,
        file: aiHit.file,
        ...(aiHit.line ? { line: aiHit.line } : {}),
        reason:
          'El proyecto integra un proveedor de IA generativa y cuenta con interfaz web, pero no se detectó texto informativo indicando al usuario que interactúa con IA o contenido asistido por IA.',
        howToFix:
          'Incluye un aviso claro en la UI (por ejemplo "Asistido por IA" o "Contenido generado mediante IA") conforme a las obligaciones de transparencia del Reglamento Europeo de IA (Art. 50).'
      });
    }
  }

  // 4. LSSI-CE / Comercio electrónico — Pasarelas de pago sin referencias a Aviso Legal / Términos
  if (viewFiles.length > 0 && !LEGAL_NOTICE_REGEX.test(combinedViewsText)) {
    let paymentHit: { label: string; file: string; line?: number } | undefined;
    for (const file of files) {
      if (path.basename(file.relativePath) === 'package-lock.json') continue;
      for (const pattern of PAYMENT_PATTERNS) {
        if (pattern.regex.test(file.content)) {
          const line = findFirstLine(file.content, pattern.regex);
          paymentHit = {
            label: pattern.label,
            file: file.relativePath,
            ...(line ? { line } : {})
          };
          break;
        }
      }
      if (paymentHit) break;
    }

    if (paymentHit) {
      findings.push({
        severity: 'warning',
        title: `[LSSI-CE] Pasarela de pago (${paymentHit.label}) sin referencias visibles a Aviso Legal o Términos`,
        file: paymentHit.file,
        ...(paymentHit.line ? { line: paymentHit.line } : {}),
        reason:
          'Se detectó integración de pagos online con interfaz web sin enlaces visibles a Aviso Legal o Términos y Condiciones en las vistas.',
        howToFix:
          'Añade enlaces visibles en el pie de página a Aviso Legal (datos identificativos LSSI-CE), Condiciones de Contratación y Política de Privacidad.'
      });
    }
  }

  return {
    filesScanned: files.length,
    findings,
    disclaimer: DISCLAIMER
  };
}
