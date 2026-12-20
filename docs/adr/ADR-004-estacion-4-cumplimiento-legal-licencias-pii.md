# ADR-004: Controles locales de cumplimiento legal, licencias y PII en la Estación 4

- **Fecha:** 2026-12-20
- **Estado:** Aceptado

## Contexto
La Estación 4 (`security-cves`) ya cubre auditoría de CVEs, escaneo de secretos/IPs en `http://`, patrones críticos (`eval()` / `shell: true`), el Checklist OWASP ASVS / RGPD Art. 32 (`ADR-002`) y el perfil opcional `--compliance eu` (trackers sin CMP, formularios PII sin política de privacidad, SDKs de IA en vistas web y pasarelas de pago sin aviso legal).

Antes de publicar repositorios open-source, APIs, servidores MCP o aplicaciones web, siguen existiendo cuatro riesgos frecuentes que no requieren red ni cuentas para prevenirse en local: ausencia de archivos legales base (`LICENSE` y `SECURITY.md`), entrada de dependencias con licencias copyleft fuertes incompatibles (`AGPL`/`GPL` en proyectos `MIT` o propietarios), exposición accidental de datos personales (PII) en código o fixtures (DNI/NIE, correos o teléfonos personales) y consumo de datasets públicos oficiales sin atribución visible.

## Decisión
Añadir dos escáneres modulares, 100 % locales y sin acceso a red, ejecutados desde la Estación 4 sin alterar el modelo de 7 estaciones ni duplicar `EuComplianceScanner.ts`:
1. **`LicenseCompatibilityScanner.ts`:** verifica la presencia de `LICENSE` (salvo repositorios explícitamente privados o propietarios) y `SECURITY.md`, e inspecciona dependencias de ejecución en `package-lock.json` y `composer.lock` alertando sobre licencias `AGPL`/`GPL` en proyectos permisivos o propietarios (ignorando `LGPL`, licencias duales con alternativa permisiva y `devDependencies`).
2. **`LegalPiiScanner.ts`:** escanea código y fixtures en busca de DNI/NIE españoles con validación real de dígito de control (módulo 23), correos reales fuera de dominios reservados (`@example.com`, `@test.local`, etc.) y teléfonos `+34`, además de comprobar atribución visible en vistas o `README` cuando se consumen hosts oficiales de datos abiertos.
3. **Configuración y severidad (`legalChecks` en `itv.config.json`):** habilitado por defecto en modo `OBSERVACIONES` (`warning`) para no bloquear prototipos locales. Los equipos pueden ajustar `enabled`, `requireLegalFiles` o activar `failOnFindings: true` para convertir hallazgos en bloqueo de push (`DESFAVORABLE`).
4. **Aviso explícito:** toda salida incluye la nota de que se trata de una verificación técnica de diligencia debida y no sustituye asesoramiento jurídico formal.

## Consecuencias
- **Positivas:** prevención temprana y sin falsos bloqueos de riesgos legales y de privacidad en cada ejecución `--fast`; módulos pequeños e independientes con tests unitarios aislados y limpieza de voseo en las recomendaciones de la Estación 4.
- **Trade-offs:** las heurísticas estáticas de PII y licencias pueden requerir exclusiones en casos borde (mitigado con `legalChecks` en `itv.config.json`, validación módulo 23 en DNI/NIE y listas de valores sintéticos/dominios reservados).
