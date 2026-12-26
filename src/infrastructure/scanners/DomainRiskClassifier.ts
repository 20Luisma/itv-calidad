import type { DomainRiskCategory, DomainRiskMatch } from '../../domain/domainAudit.js';
import type { SupportedLang } from '../../domain/i18n.js';

interface RiskSignalPattern {
  readonly label: string;
  readonly regex: RegExp;
  readonly useStrippedCode?: boolean;
}

interface RiskRule {
  readonly category: DomainRiskCategory;
  readonly severity: 'high' | 'medium';
  readonly patterns: readonly RiskSignalPattern[];
}

const DOMAIN_RISK_RULES: readonly RiskRule[] = [
  {
    category: 'geospatial-proximity',
    severity: 'high',
    patterns: [
      { label: 'haversine', regex: /\bhaversine\b/i },
      { label: 'distance', regex: /\bdistance\b|\bdistancias?\b/i },
      { label: 'radius', regex: /\bradius\b|\bradio\b/i },
      { label: 'withinRadius', regex: /\bwithinRadius\b|\bnearby\b|\bcercan[oa]s?\b/i },
      { label: 'bbox-polygon', regex: /\b(bbox|polygon)\b/i },
      { label: 'coordinates', regex: /\b(lat(itude)?|lon(gitude)?|lng|coord(s|enadas?)?)\b/i },
      { label: 'math-geo', regex: /\bMath\.(hypot|atan2)\b/ },
      { label: 'units-distance', regex: /\b(meters?|metros?|km)\b/i },
      { label: 'proximity', regex: /\b(geo(metry|spatial)?|proximity|proximidad)\b/i }
    ]
  },
  {
    category: 'aggregation-double-count',
    severity: 'high',
    patterns: [
      { label: 'reduce', regex: /\.reduce\s*\(/ },
      {
        label: 'aggregate-ops',
        regex: /\b(sum|count|total|aggregate|groupBy|dedup|deduplicate|unique|histogram|tally)\b/i
      },
      {
        label: 'sql-group-join',
        regex:
          /\b(?:GROUP\s+BY|(?:INNER|LEFT|RIGHT|FULL|CROSS)\s+JOIN|JOIN\s+[a-zA-Z_][\w.]*\s+(?:AS\s+\w+\s+)?ON\b)/i
      },
      { label: 'set-map', regex: /\bnew\s+(Set|Map)\b/ },
      { label: 'accumulator-plus-eq', regex: /\+=/ },
      { label: 'nested-loops', regex: /for\s*\([^)]*\)\s*\{[\s\S]{0,400}for\s*\(/ }
    ]
  },
  {
    category: 'rounding-division-dates',
    severity: 'medium',
    patterns: [
      { label: 'rounding', regex: /\btoFixed\s*\(|\bMath\.(round|floor|ceil|trunc)\s*\(/ },
      {
        label: 'currency-math',
        regex: /\b(Decimal|BigNumber|cents|centavos|currency|price|precio|amount|subtotal|tax|iva|discount|fee)\b/i
      },
      {
        label: 'division',
        regex: /(?<![:/.\w])[a-zA-Z0-9_)\]]\s+\/\s+[a-zA-Z0-9_(]/,
        useStrippedCode: true
      },
      {
        label: 'dates-timezones',
        regex: /\b(new\s+Date|Date\.parse|toISOString|UTC|timezone|tz|getMonth|setHours|dayjs|luxon|date-fns|datetime|timedelta|DateTimeImmutable)\b/i
      }
    ]
  },
  {
    category: 'authorization-idor',
    severity: 'high',
    patterns: [
      {
        label: 'ownership-ids',
        regex: /\b(userId|user_id|ownerId|owner_id|tenantId|tenant_id|accountId|account_id|orgId|org_id)\b/
      },
      {
        label: 'external-params',
        regex: /\b(req\.params|req\.query|request\.args)\b|\$_(?:GET|POST)\b/
      },
      { label: 'id-lookup', regex: /\b(findById|getById|deleteById|updateById|loadById)\b/ },
      {
        label: 'auth-check',
        regex: /\b(authorize|canAccess|hasPermission|checkOwner|isAdmin|role|permission)\b/i
      },
      { label: 'sql-where-id', regex: /\bWHERE\s+id\s*=/i }
    ]
  },
  {
    category: 'null-error-handling',
    severity: 'medium',
    patterns: [
      { label: 'empty-catch', regex: /catch\s*(?:\([^)]*\))?\s*\{\s*\}/ },
      { label: 'zero-fallback', regex: /(?:\?\?|\|\|)\s*0\b/ },
      { label: 'unsafe-any', regex: /\bas\s+any\b/ },
      { label: 'nan-infinity', regex: /\b(Number\.isNaN|isNaN|Infinity|NaN)\b/ },
      { label: 'non-null-assertion', regex: /[a-zA-Z0-9_)\]]!\./ }
    ]
  }
];

const HIGH_SEVERITY_ROUNDING_SIGNALS = new Set(['currency-math', 'division']);
const ITERATION_OR_COUNT_REGEX =
  /\b(for|forEach|filter|map|reduce|count|sum|total|push|add|assign|match|evaluate)\b|\+=/i;

const RADIUS_ASSIGN_REGEX =
  /(?:radius|radio|max_?dist(?:ance)?|threshold|umbral)\s*(?:=|:|<=|>=|<|>)\s*(\d+(?:\.\d+)?)/i;
const METERS_LITERAL_REGEX = /\b(\d+(?:\.\d+)?)\s*(?:m|meters?|metros?)\b/i;

export function extractNumericRadiusMeters(content: string): number | undefined {
  const assignMatch = RADIUS_ASSIGN_REGEX.exec(content);
  const rawValue = assignMatch?.[1] ?? METERS_LITERAL_REGEX.exec(content)?.[1];
  if (!rawValue) return undefined;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100_000) return undefined;
  return parsed;
}

function computeThreePointDistances(radiusMeters?: number): {
  readonly radius: number;
  readonly inside: number;
  readonly outside: number;
} {
  if (!radiusMeters || radiusMeters === 18) {
    return { radius: 18, inside: 15, outside: 20 };
  }
  const inside = Math.max(1, Math.round(radiusMeters - Math.max(1, Math.round(radiusMeters * 0.17))));
  const outside = Math.round(radiusMeters + Math.max(1, Math.round(radiusMeters * 0.11)));
  return { radius: radiusMeters, inside, outside };
}

function buildCopy(
  category: DomainRiskCategory,
  lang: SupportedLang,
  radiusMeters?: number,
  geoOverlap = false
): { readonly invariant: string; readonly proposal: string } {
  const pts = computeThreePointDistances(radiusMeters);

  if (category === 'geospatial-proximity') {
    return lang === 'en'
      ? {
          invariant: `Proximity filtering around ${pts.radius} m must respect exact boundaries and avoid double-counting overlapping entities.`,
          proposal: `Create a 3-point synthetic fixture (radius ${pts.radius} m): entity A at ${pts.inside} m, neighboring entity B at ${pts.inside} m, and entity C at ${pts.outside} m. Assert exact boundary inclusion/exclusion and that shared observations are attributed at most once.`
        }
      : {
          invariant: `El filtrado por proximidad alrededor de ${pts.radius} m debe respetar fronteras exactas y evitar la doble contabilización en entidades cercanas.`,
          proposal: `Construir una prueba sintética con 3 puntos (radio ${pts.radius} m): entidad A a ${pts.inside} m, entidad B vecina a ${pts.inside} m y entidad C a ${pts.outside} m. Verificar la frontera exacta de inclusión/exclusión y que no exista doble contabilización.`
        };
  }

  if (category === 'aggregation-double-count' && geoOverlap) {
    return lang === 'en'
      ? {
          invariant: 'Entities falling within overlapping proximity radii must not be double-counted in aggregated totals.',
          proposal: `Run a 3-point overlap test (radius ${pts.radius} m): entity A at ${pts.inside} m, neighboring entity B at ${pts.inside} m, and entity C at ${pts.outside} m. Verify the total reflects unique entities/events without duplicate attribution.`
        }
      : {
          invariant: 'Las entidades cercanas dentro de radios de proximidad solapados no deben sufrir doble contabilización en los totales agregados.',
          proposal: `Ejecutar una prueba sintética de solapamiento con 3 puntos (radio ${pts.radius} m): entidad A a ${pts.inside} m, entidad B vecina a ${pts.inside} m y entidad C a ${pts.outside} m. Verificar que el conteo final evite la doble contabilización.`
        };
  }

  const copyMap: Record<Exclude<DomainRiskCategory, 'geospatial-proximity'>, { es: [string, string]; en: [string, string] }> = {
    'aggregation-double-count': {
      es: [
        'Las agregaciones, sumas y conteos deben preservar idempotencia y unicidad ante elementos duplicados o cruces múltiples.',
        'Inyectar colecciones con elementos duplicados, listas vacías y claves coincidentes en bucles o joins; comprobar que la suma/conteo coincide con el conjunto deduplicado.'
      ],
      en: [
        'Aggregations, sums, and counts must preserve idempotency and uniqueness across duplicate items or multi-row joins.',
        'Feed collections with duplicate records, empty inputs, and colliding keys across loops or joins; assert totals match the deduplicated set.'
      ]
    },
    'rounding-division-dates': {
      es: [
        'Los cálculos de redondeo, divisiones y ventanas de fechas/zonas horarias no deben perder precisión, dividir por cero ni desplazar días en fronteras UTC.',
        'Probar montos decimales (0.1 + 0.2), denominadores en cero, años bisiestos y cambios de horario/medianoche UTC (23:59 vs 00:00).'
      ],
      en: [
        'Rounding, division, and date/timezone calculations must not lose precision, divide by zero, or shift calendar days at UTC boundaries.',
        'Test decimal amounts (0.1 + 0.2), zero denominators, leap years, and DST/midnight UTC transitions (23:59 vs 00:00).'
      ]
    },
    'authorization-idor': {
      es: [
        'Todo acceso, modificación o borrado por identificador debe validar propiedad del recurso (anti-IDOR) y permisos del usuario autenticado.',
        'Ejecutar pruebas negativas donde el usuario A intenta leer/modificar/eliminar un recurso del usuario B cambiando solo el ID, esperando rechazo explícito (403/404).'
      ],
      en: [
        'Every read, update, or delete by identifier must enforce resource ownership (anti-IDOR) and authenticated user permissions.',
        'Run negative tests where user A attempts to access/mutate/delete a resource belonging to user B by swapping only the ID, expecting explicit denial (403/404).'
      ]
    },
    'null-error-handling': {
      es: [
        'Los valores nulos, vacíos o fallos inesperados no deben silenciarse ni enmascararse como ceros válidos o éxitos falsos.',
        'Inyectar entradas null/undefined, objetos vacíos, NaN/Infinity y errores forzados; verificar que el sistema falle explícitamente o aplique un fallback documentado.'
      ],
      en: [
        'Null/empty inputs or unexpected errors must not be silently swallowed or disguised as valid zeros or false successes.',
        'Inject null/undefined values, empty objects, NaN/Infinity, and forced exceptions; verify explicit error handling or a documented safe fallback.'
      ]
    }
  };

  const entry = copyMap[category][lang];
  return { invariant: entry[0], proposal: entry[1] };
}

function stripCommentsAndImports(content: string): string {
  return content
    .split(/\r?\n/)
    .filter((line) => !/^\s*import\b/.test(line))
    .map((line) => line.replace(/(^|\s)(?:\/\/|#).*$/, '$1'))
    .join('\n');
}

export function classifyDomainFileRisks(
  _relativePath: string,
  content: string,
  lang: SupportedLang
): DomainRiskMatch[] {
  const matches: DomainRiskMatch[] = [];
  const radiusMeters = extractNumericRadiusMeters(content);
  const strippedContent = stripCommentsAndImports(content);

  for (const rule of DOMAIN_RISK_RULES) {
    const signals = rule.patterns
      .filter((pattern) => pattern.regex.test(pattern.useStrippedCode ? strippedContent : content))
      .map((pattern) => pattern.label);

    if (signals.length === 0) continue;

    const severity: 'high' | 'medium' =
      rule.category === 'rounding-division-dates' &&
      signals.some((sig) => HIGH_SEVERITY_ROUNDING_SIGNALS.has(sig))
        ? 'high'
        : rule.severity;

    const copy = buildCopy(rule.category, lang, radiusMeters, false);
    matches.push({
      category: rule.category,
      severity,
      signals,
      invariantToAttack: copy.invariant,
      syntheticTestProposal: copy.proposal
    });
  }

  const hasGeo = matches.some((m) => m.category === 'geospatial-proximity');
  const hasAgg = matches.some((m) => m.category === 'aggregation-double-count');
  if (hasGeo && ITERATION_OR_COUNT_REGEX.test(content)) {
    const geoCopy = buildCopy('aggregation-double-count', lang, radiusMeters, true);
    if (hasAgg) {
      const idx = matches.findIndex((m) => m.category === 'aggregation-double-count');
      const existing = matches[idx];
      if (existing) {
        matches[idx] = {
          category: existing.category,
          severity: 'high',
          signals: [...new Set([...existing.signals, 'geospatial-overlap-double-count'])],
          invariantToAttack: geoCopy.invariant,
          syntheticTestProposal: geoCopy.proposal
        };
      }
    } else {
      matches.push({
        category: 'aggregation-double-count',
        severity: 'high',
        signals: ['geospatial-overlap-double-count'],
        invariantToAttack: geoCopy.invariant,
        syntheticTestProposal: geoCopy.proposal
      });
    }
  }

  return matches;
}
