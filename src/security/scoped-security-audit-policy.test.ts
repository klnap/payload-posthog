import { describe, expect, test } from 'bun:test'
import {
  buildMonacoDomPurifyExceptionApplicable,
  buildScopedAuditArgs,
  evaluateScopedAuditReport,
  happyDomPlaygroundException,
  monacoDomPurifyException,
} from '../../scripts/scoped-security-audit-policy.mjs'

const manifest = {
  name: '@klnap/payload-posthog',
  version: '0.4.3',
  files: ['dist', 'README.md', 'CHANGELOG.md', 'SECURITY.md', 'LICENSE'],
  dependencies: { pino: '^9.14.0', 'server-only': '^0.0.1' },
  peerDependencies: { payload: '>=3.94.1 <4' },
}
const playgroundManifest = { private: true }
const lock = {
  workspaces: {
    'example/payload': {
      dependencies: { '@payloadcms/richtext-lexical': '3.94.1' },
    },
    'example/next': { dependencies: {} },
  },
  packages: {
    '@payloadcms/richtext-lexical': [
      '@payloadcms/richtext-lexical@3.94.1',
      '',
      { dependencies: { '@lexical/headless': '0.50.0' } },
    ],
    '@lexical/headless': [
      '@lexical/headless@0.50.0',
      '',
      { dependencies: { 'happy-dom': '^20.9.0' } },
    ],
    'happy-dom': ['happy-dom@20.14.6', '', {}],
  },
}
const authorizedTime = Date.parse(happyDomPlaygroundException.authorizedAt)
const auditReport = {
  'happy-dom': [
    {
      url: 'https://github.com/advisories/GHSA-834v-8h66-3h79',
      severity: 'high',
      vulnerable_versions: '>=17.0.0 <=21.0.3',
    },
    {
      url: 'https://github.com/advisories/GHSA-c8p4-j97h-3vg8',
      severity: 'high',
      vulnerable_versions: '<=20.14.6',
    },
  ],
  esbuild: [
    {
      url: 'https://github.com/advisories/GHSA-67mh-4wv8-2f99',
      severity: 'moderate',
      vulnerable_versions: '<=0.24.2',
    },
  ],
}

describe('scoped Happy DOM security audit policy', () => {
  test('audits all advisories and recognizes only the exact authorized findings', () => {
    const result = buildScopedAuditArgs({
      now: authorizedTime + 1,
      manifest,
      playgroundManifest,
      lock,
    })

    expect(result.exceptionApplicable).toBe(true)
    expect(result.args).toEqual(['audit', '--audit-level=high', '--json'])

    expect(
      evaluateScopedAuditReport({
        exceptionApplicable: result.exceptionApplicable,
        report: auditReport,
      })
    ).toEqual({
      exceptionApplied: true,
      allowedAdvisories: ['GHSA-834v-8h66-3h79', 'GHSA-c8p4-j97h-3vg8'],
      blockingFindings: [],
    })
  })

  test('does not depend on a hard-coded release version', () => {
    const result = buildScopedAuditArgs({
      now: authorizedTime + 1,
      manifest: { ...manifest, version: '0.4.4' },
      playgroundManifest,
      lock,
    })

    expect(result.exceptionApplicable).toBe(true)
  })

  test('runs the unfiltered audit at and after expiry', () => {
    for (const now of [
      Date.parse(happyDomPlaygroundException.expiresAt),
      Date.now() + 15 * 86400000,
    ]) {
      const { exceptionApplicable } = buildScopedAuditArgs({
        now,
        manifest,
        playgroundManifest,
        lock,
      })
      expect(exceptionApplicable).toBe(false)
      expect(
        evaluateScopedAuditReport({ exceptionApplicable, report: auditReport }).blockingFindings
      ).toHaveLength(2)
      expect(buildScopedAuditArgs({ now, manifest, playgroundManifest, lock })).toEqual({
        args: ['audit', '--audit-level=high', '--json'],
        exceptionApplicable: false,
      })
    }
  })

  test('runs the unfiltered audit when the private or published-package boundary changes', () => {
    const cases = [
      { playgroundManifest: { private: false } },
      { lock: { ...lock, workspaces: {} } },
      {
        lock: {
          ...lock,
          packages: { ...lock.packages, 'happy-dom': ['happy-dom@21.0.4', '', {}] },
        },
      },
      {
        lock: {
          ...lock,
          packages: {
            ...lock.packages,
            'other-package': [
              'other-package@1.0.0',
              '',
              { dependencies: { 'happy-dom': '^20.14.6' } },
            ],
          },
        },
      },
      {
        lock: {
          ...lock,
          packages: {
            ...lock.packages,
            'other-lexical': [
              'other-lexical@1.0.0',
              '',
              { dependencies: { '@lexical/headless': '0.50.0' } },
            ],
          },
        },
      },
      {
        manifest: { ...manifest, files: [...manifest.files, 'example'] },
      },
      {
        manifest: {
          ...manifest,
          dependencies: { ...manifest.dependencies, 'happy-dom': '20.14.6' },
        },
      },
    ]

    for (const input of cases) {
      expect(
        buildScopedAuditArgs({
          now: authorizedTime + 1,
          manifest,
          playgroundManifest,
          lock,
          ...input,
        })
      ).toEqual({
        args: ['audit', '--audit-level=high', '--json'],
        exceptionApplicable: false,
      })
    }
  })

  test('blocks unexpected high findings, critical severity changes, and changed advisory ranges', () => {
    const alteredReports = [
      {
        ...auditReport,
        other: [
          {
            url: 'https://github.com/advisories/GHSA-OTHER-1111-2222',
            severity: 'high',
            vulnerable_versions: '*',
          },
        ],
      },
      {
        ...auditReport,
        'happy-dom': [
          { ...auditReport['happy-dom'][0], severity: 'critical' },
          auditReport['happy-dom'][1],
        ],
      },
      {
        ...auditReport,
        'happy-dom': [
          { ...auditReport['happy-dom'][0], vulnerable_versions: '<=20.14.6' },
          auditReport['happy-dom'][1],
        ],
      },
    ]

    for (const report of alteredReports) {
      const decision = evaluateScopedAuditReport({ exceptionApplicable: true, report })
      expect(decision.blockingFindings.length).toBeGreaterThan(0)
    }
  })
})

describe('scoped monaco DOMPurify security audit policy', () => {
  const monacoLock = {
    packages: {
      'monaco-editor': ['monaco-editor@0.58.0', '', { dependencies: { dompurify: '3.4.17' } }],
      'monaco-editor/dompurify': ['dompurify@3.4.17', '', {}],
      dompurify: ['dompurify@3.5.0', '', {}],
      '@monaco-editor/react': ['@monaco-editor/react@4.7.0', '', {}],
      '@payloadcms/ui': [
        '@payloadcms/ui@3.94.1',
        '',
        { dependencies: { '@monaco-editor/react': '4.7.0' } },
      ],
    },
  }
  const monacoTime = Date.parse(monacoDomPurifyException.authorizedAt)
  const monacoReport = {
    dompurify: [
      {
        url: 'https://github.com/advisories/GHSA-hrxw-jjj6-2g2j',
        severity: 'high',
        vulnerable_versions: '<3.5.0',
      },
      {
        url: 'https://github.com/advisories/GHSA-qm7q-q8h9-jg8q',
        severity: 'moderate',
        vulnerable_versions: '<3.4.18',
      },
    ],
  }
  const applicable = (input = {}) =>
    buildMonacoDomPurifyExceptionApplicable({
      now: monacoTime + 1,
      manifest,
      playgroundManifest,
      lock: monacoLock,
      ...input,
    })

  test('allows only the exact vendored DOMPurify advisories alongside the Happy DOM exception', () => {
    expect(applicable()).toBe(true)
    expect(
      evaluateScopedAuditReport({
        exceptionApplicable: true,
        monacoExceptionApplicable: true,
        report: { ...auditReport, ...monacoReport },
      })
    ).toEqual({
      exceptionApplied: true,
      allowedAdvisories: ['GHSA-834v-8h66-3h79', 'GHSA-c8p4-j97h-3vg8', 'GHSA-hrxw-jjj6-2g2j'],
      blockingFindings: [],
    })
  })

  test('keeps DOMPurify blocking when the exception is not applicable or expired', () => {
    expect(applicable({ now: Date.parse(monacoDomPurifyException.expiresAt) })).toBe(false)
    expect(
      evaluateScopedAuditReport({
        exceptionApplicable: true,
        report: monacoReport,
      }).blockingFindings
    ).toHaveLength(1)
  })

  test('fails closed when the vendored graph or the published boundary changes', () => {
    const cases = [
      { lock: { packages: { ...monacoLock.packages, dompurify: ['dompurify@3.4.17', '', {}] } } },
      {
        lock: {
          packages: {
            ...monacoLock.packages,
            'monaco-editor/dompurify': ['dompurify@3.5.0', '', {}],
          },
        },
      },
      {
        manifest: {
          ...manifest,
          dependencies: { ...manifest.dependencies, dompurify: '3.4.17' },
        },
      },
      { playgroundManifest: { private: false } },
    ]
    for (const input of cases) expect(applicable(input)).toBe(false)
  })
})
