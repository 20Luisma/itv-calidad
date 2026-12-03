import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SKILL_PATH = path.join(process.cwd(), 'skills', 'itv-pre-push-gate', 'SKILL.md');

describe('Agent Skill oficial (skills/itv-pre-push-gate/SKILL.md) (#24)', () => {
  it('cumple el estándar Agent Skills y las reglas de auditoría Snyk (solo lectura, sin npx -y ni URLs remotas)', async () => {
    const content = await readFile(SKILL_PATH, 'utf8');
    const lines = content.split(/\r?\n/);

    expect(lines.length).toBeLessThan(500);
    expect(content.startsWith('---\n')).toBe(true);

    const fmMatch = /^---\n([\s\S]*?)\n---/.exec(content);
    expect(fmMatch).not.toBeNull();
    const frontmatter = fmMatch?.[1] ?? '';

    const nameMatch = /^name:\s*([a-z0-9-]+)$/m.exec(frontmatter);
    expect(nameMatch?.[1]).toBe('itv-pre-push-gate');
    expect((nameMatch?.[1] ?? '').length).toBeLessThanOrEqual(64);
    expect(frontmatter).toContain('description:');
    expect(frontmatter).toContain('license: MIT');

    expect(content).toContain('itv-calidad . --fast');
    expect(content).toContain('--sarif');
    expect(content).toContain('itv.config.json');

    // Reglas anti-alertas Snyk (E004, W012, W013)
    expect(content).not.toContain('npx -y');
    expect(content).not.toContain('ghcr.io/');
    expect(content).not.toContain('--init-hook');
  });
});
