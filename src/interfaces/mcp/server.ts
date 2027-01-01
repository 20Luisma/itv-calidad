#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { handleAuditDataInvariants } from './dataInvariantsHandlers.js';
import {
  handleAuditDomainInvariantsPrompt,
  handlePrepareDomainInvariantAudit
} from './domainAuditHandlers.js';
import {
  handleListStations,
  handlePrePushGatePrompt,
  handleReadPrePushSkillResource,
  handleRunItv,
  handleSecurityChecklist,
  SKILL_URI
} from './handlers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://itv-calidad/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

async function loadMcpAppHtml(): Promise<string> {
  const candidates = [
    path.join(__dirname, 'app.html'),
    path.resolve(__dirname, '../../../dist/interfaces/mcp/app.html')
  ];
  for (const filePath of candidates) {
    try {
      const html = await readFile(filePath, 'utf8');
      if (html.trim().length > 0) return html;
    } catch {
      // probar siguiente ruta
    }
  }
  return '<!doctype html><html lang="es"><body><p>Ejecuta <code>npm run build</code> para compilar la UI de la MCP App.</p></body></html>';
}

const server = new McpServer({
  name: 'itv-calidad',
  version: '1.15.1'
});

server.registerResource(
  'itv-dashboard-app',
  APP_URI,
  {
    title: 'ITV de Código — Cabina Interactiva',
    description: 'Interfaz visual interactiva de las 7 estaciones de ITV de Código.',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false
      }
    }
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: await loadMcpAppHtml()
      }
    ]
  })
);

server.registerResource(
  'itv-pre-push-gate-skill',
  SKILL_URI,
  {
    title: 'ITV Pre-Push Gate Skill (SKILL.md)',
    description:
      'Read-only 7-station pre-push quality & security workflow (SKILL.md) for AI coding agents.',
    mimeType: 'text/markdown'
  },
  async () => handleReadPrePushSkillResource()
);

server.registerPrompt(
  'itv-pre-push-gate',
  {
    title: 'ITV Pre-Push Quality & Security Gate',
    description:
      'Run the deterministic 7-station pre-push quality & security gate before git push, PR, or release.',
    argsSchema: {
      repoPath: z
        .string()
        .optional()
        .describe('Absolute path to the repository to audit (optional)'),
      compliance: z
        .enum(['eu'])
        .optional()
        .describe('Optional EU technical compliance profile ("eu")')
    }
  },
  async (args) => handlePrePushGatePrompt(args)
);

server.registerTool(
  'list_itv_stations',
  {
    title: 'Listar Estaciones ITV',
    description:
      'Lista las 7 estaciones de inspección de ITV de Código (sintaxis, tipos, tests/cobertura, seguridad/OWASP, E2E, WCAG y deuda técnica).',
    inputSchema: {},
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  },
  async () => handleListStations()
);

server.registerTool(
  'run_itv',
  {
    title: 'ITV de Código',
    description:
      'Ejecuta la ITV de Código completa (7 estaciones, incluyendo suites de tests/E2E del repositorio objetivo) sobre un repositorio local antes de hacer git push o deploy, y renderiza la cabina visual interactiva.',
    inputSchema: {
      repoPath: z
        .string()
        .optional()
        .describe('Ruta absoluta al repositorio local a inspeccionar (opcional al abrir el panel)'),
      minCoverage: z
        .number()
        .min(0)
        .max(100)
        .optional()
        .describe('Umbral mínimo de cobertura en % (por defecto 75)'),
      targetUrl: z.string().url().optional().describe('URL local opcional para auditoría WCAG en vivo'),
      format: z.enum(['json', 'markdown']).optional().describe('Formato de salida: json (default) o markdown'),
      lang: z.enum(['es', 'en']).optional().describe('Idioma de salida para reportes y mensajes: es (default) o en'),
      compliance: z
        .array(z.enum(['eu']))
        .optional()
        .describe('Perfiles opcionales de compliance técnico (ej. ["eu"] para RGPD, EU AI Act, LSSI-CE y EAA)')
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true
    },
    _meta: {
      ui: {
        resourceUri: APP_URI
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'ITV de Código' },
          { type: 'global', title: 'ITV de Código' }
        ]
      }
    }
  },
  async (args) => handleRunItv(args)
);

server.registerTool(
  'get_security_checklist',
  {
    title: 'Checklist de Seguridad OWASP / RGPD',
    description:
      'Ejecuta únicamente la Estación 4 de seguridad (CVEs, secretos, IPs, cabeceras HTTP) sin ejecutar suites de tests del repositorio y devuelve el Checklist OWASP ASVS / RGPD Art. 32.',
    inputSchema: {
      repoPath: z.string().min(1).describe('Ruta absoluta al repositorio local a auditar')
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (args) => handleSecurityChecklist(args)
);

server.registerTool(
  'prepare_domain_invariant_audit',
  {
    title: 'Preparar Auditoría de Invariantes de Dominio',
    description:
      'Genera de forma determinista y en solo lectura un brief de auditoría de invariantes de dominio (archivos priorizados, heurísticas de riesgo, runner de tests nativo y plantilla reproducible) sin invocar LLMs ni requerir API keys.',
    inputSchema: {
      repoPath: z.string().min(1).describe('Ruta absoluta al repositorio local a analizar'),
      lang: z.enum(['es', 'en']).optional().describe('Idioma de salida: es (default) o en'),
      format: z.enum(['json', 'markdown']).optional().describe('Formato de salida: json (default) o markdown'),
      maxFiles: z.number().int().min(1).max(30).optional().describe('Límite máximo de archivos priorizados a inspeccionar'),
      maxBytesPerFile: z
        .number()
        .int()
        .min(1024)
        .max(131072)
        .optional()
        .describe('Límite máximo de bytes leídos por archivo'),
      diffBase: z.string().optional().describe('Referencia Git opcional para priorizar cambios (ej. main)')
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  },
  async (args) => handlePrepareDomainInvariantAudit(args)
);

server.registerTool(
  'audit_data_invariants',
  {
    title: 'Auditar Invariantes de Datos y Negocio',
    description:
      'Evalúa de forma local y determinista las reglas declarativas de itv.invariants.json sobre archivos JSON/NDJSON locales y, si están configurados, ejecuta test:invariants o customCommand del repositorio objetivo (0 API keys).',
    inputSchema: {
      repoPath: z.string().min(1).describe('Ruta absoluta al repositorio local a auditar'),
      configFile: z
        .string()
        .optional()
        .describe('Ruta relativa opcional al archivo de configuración (default: itv.invariants.json)'),
      lang: z.enum(['es', 'en']).optional().describe('Idioma de salida: es (default) o en'),
      format: z.enum(['json', 'markdown']).optional().describe('Formato de salida: json (default) o markdown')
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  async (args) => handleAuditDataInvariants(args)
);

server.registerPrompt(
  'audit_domain_invariants',
  {
    title: 'Audit Domain Invariants (Adversarial)',
    description:
      'Guide the agent step by step to write deterministic adversarial tests for domain invariants using the native test runner (0 API keys).',
    argsSchema: {
      repoPath: z.string().optional().describe('Absolute path to the repository to audit (optional)'),
      lang: z.enum(['es', 'en']).optional().describe('Language for the guided prompt: es (default) or en')
    }
  },
  async (args) => handleAuditDomainInvariantsPrompt(args)
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[itv-calidad MCP App] Servidor listo por stdio con UI interactiva.');
}

main().catch((error) => {
  console.error('[itv-calidad MCP] Error fatal:', error);
  process.exit(1);
});
