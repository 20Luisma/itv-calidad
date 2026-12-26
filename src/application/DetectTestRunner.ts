import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { DetectedTestRunner } from '../domain/domainAudit.js';
import type { RepoStack } from '../domain/types.js';

interface PackageJsonDeps {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface ComposerJsonDeps {
  scripts?: Record<string, string | string[]>;
  require?: Record<string, string>;
  'require-dev'?: Record<string, string>;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readTextSafe(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

async function readJsonSafe<T>(filePath: string): Promise<T | null> {
  const raw = await readTextSafe(filePath);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function detectNodeRunner(
  repoPath: string,
  stack: RepoStack
): Promise<DetectedTestRunner | null> {
  const pkg = await readJsonSafe<PackageJsonDeps>(path.join(repoPath, 'package.json'));
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const scriptsText = Object.values(stack.packageScripts).join(' ');

  if ('vitest' in deps || /\bvitest\b/i.test(scriptsText)) {
    return {
      kind: 'vitest',
      name: 'Vitest',
      command: 'npx vitest run',
      detectedFrom: 'package.json'
    };
  }
  if ('jest' in deps || /\bjest\b/i.test(scriptsText)) {
    return {
      kind: 'jest',
      name: 'Jest',
      command: 'npx jest',
      detectedFrom: 'package.json'
    };
  }
  if (/node\s+--test/i.test(scriptsText)) {
    return {
      kind: 'node-test',
      name: 'Node Test Runner',
      command: 'node --test',
      detectedFrom: 'package.json'
    };
  }
  if (stack.packageScripts.test) {
    return {
      kind: 'node-test',
      name: 'npm test',
      command: 'npm test',
      detectedFrom: 'package.json'
    };
  }
  return null;
}

async function detectRunnerForStack(
  repoPath: string,
  stack: RepoStack,
  candidate: RepoStack['primaryStack']
): Promise<DetectedTestRunner | null> {
  if (candidate === 'node' && stack.hasPackageJson) {
    return await detectNodeRunner(repoPath, stack);
  }
  if (candidate === 'python') {
    const hasPytestIni = await fileExists(path.join(repoPath, 'pytest.ini'));
    if (stack.hasPythonProject || hasPytestIni) {
      return {
        kind: 'pytest',
        name: 'pytest',
        command: 'pytest -q',
        detectedFrom: hasPytestIni ? 'pytest.ini' : 'pyproject.toml'
      };
    }
  }
  if (candidate === 'php' && stack.hasComposerJson) {
    const composer = await readJsonSafe<ComposerJsonDeps>(path.join(repoPath, 'composer.json'));
    const allDeps = { ...(composer?.require ?? {}), ...(composer?.['require-dev'] ?? {}) };
    const hasPhpunit =
      'phpunit/phpunit' in allDeps ||
      /\bphpunit\b/i.test(Object.values(stack.composerScripts).join(' '));
    return {
      kind: 'phpunit',
      name: 'PHPUnit',
      command: hasPhpunit ? 'vendor/bin/phpunit' : 'composer test',
      detectedFrom: 'composer.json'
    };
  }
  if (candidate === 'go' && stack.hasGoProject) {
    return { kind: 'go-test', name: 'go test', command: 'go test ./...', detectedFrom: 'go.mod' };
  }
  if (candidate === 'flutter' && stack.hasFlutterProject) {
    const pubspec = (await readTextSafe(path.join(repoPath, 'pubspec.yaml'))) ?? '';
    const isFlutter = /^\s*flutter\s*:/m.test(pubspec);
    return {
      kind: 'flutter-test',
      name: isFlutter ? 'Flutter Test' : 'Dart Test',
      command: isFlutter ? 'flutter test' : 'dart test',
      detectedFrom: 'pubspec.yaml'
    };
  }
  if (candidate === 'dotnet' && stack.hasDotnetProject) {
    return {
      kind: 'dotnet-test',
      name: 'dotnet test',
      command: 'dotnet test',
      detectedFrom: '*.csproj'
    };
  }
  return null;
}

export async function detectTestRunner(
  repoPath: string,
  stack: RepoStack
): Promise<DetectedTestRunner> {
  const orderedStacks = [
    stack.primaryStack,
    ...stack.detectedStacks.filter((s) => s !== stack.primaryStack)
  ];
  for (const candidate of orderedStacks) {
    const detected = await detectRunnerForStack(repoPath, stack, candidate);
    if (detected) return detected;
  }
  return { kind: 'unknown', name: 'unknown', command: 'manual', detectedFrom: 'none' };
}
