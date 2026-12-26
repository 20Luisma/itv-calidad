import type { DomainAuditReportTemplate } from './domainAudit.js';
import type { SupportedLang } from './i18n.js';

export function buildDomainAuditReportTemplate(lang: SupportedLang): DomainAuditReportTemplate {
  if (lang === 'en') {
    return {
      format: 'Input -> Expected -> Actual -> Determinism',
      requiredFields: ['Input', 'Expected', 'Actual', 'Determinism'],
      antiHallucinationRules: [
        'Report only failures reproduced with the native test runner command.',
        'Include exact input data, expected invariant, observed output, and repeatability status.',
        'Do not modify or commit production source files without explicit user approval.'
      ]
    };
  }
  return {
    format: 'Entrada -> Esperado -> Obtenido -> Determinismo',
    requiredFields: ['Entrada', 'Esperado', 'Obtenido', 'Determinismo'],
    antiHallucinationRules: [
      'Reportar únicamente fallos reproducidos con el runner nativo del proyecto.',
      'Incluir datos de entrada exactos, invariante esperado, salida observada y estado de determinismo.',
      'No modificar ni confirmar archivos productivos sin aprobación explícita del usuario.'
    ]
  };
}

export function buildDomainAuditWorkflowSteps(
  lang: SupportedLang,
  runnerCommand: string
): readonly string[] {
  if (lang === 'en') {
    return [
      'Read the prioritized files and the invariantsChecklist without modifying source code.',
      `Design deterministic adversarial synthetic tests (boundaries, overlap/double-counting, IDOR, null/zero) for ${runnerCommand}.`,
      `Run the tests using "${runnerCommand}" and verify whether any invariant fails reproducibly.`,
      'Report confirmed failures using Input -> Expected -> Actual -> Determinism; skip unproven speculation.',
      'Ask for explicit user approval before editing or committing any production code.'
    ];
  }
  return [
    'Leer los archivos priorizados y el listado invariantsChecklist sin modificar el código fuente.',
    `Diseñar pruebas sintéticas adversarias deterministas (fronteras, solapamiento/doble contabilización, anti-IDOR, nulos/cero) para ${runnerCommand}.`,
    `Ejecutar las pruebas con "${runnerCommand}" y verificar si algún invariante falla de forma reproducible.`,
    'Reportar los fallos confirmados usando Entrada -> Esperado -> Obtenido -> Determinismo; omitir especulaciones no verificadas.',
    'Solicitar aprobación explícita del usuario antes de editar o confirmar código productivo.'
  ];
}
