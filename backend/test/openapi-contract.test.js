const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const specification = fs.readFileSync(
  path.join(__dirname, '..', 'openapi', 'openapi.yaml'),
  'utf8',
);

test('OpenAPI documents every currently registered endpoint', () => {
  const pathsSection = specification
    .split(/^paths:\s*$/m)[1]
    .split(/^components:\s*$/m)[0];
  const documented = [];
  let currentPath;

  for (const line of pathsSection.split(/\r?\n/)) {
    const pathMatch = line.match(/^  (\/[^:]+):\s*$/);
    if (pathMatch) {
      currentPath = pathMatch[1];
      continue;
    }

    const methodMatch = line.match(
      /^    (get|post|patch|put|delete):\s*$/,
    );
    if (currentPath && methodMatch) {
      documented.push(`${methodMatch[1].toUpperCase()} ${currentPath}`);
    }
  }

  const registeredEndpoints = [
    'GET /api/health',
    'POST /api/v1/auth/login',
    'GET /api/v1/auth/me',
    'POST /api/v1/auth/logout',
    'POST /api/v1/auth/verify-email',
    'POST /api/v1/auth/reset-password',
    'POST /api/v1/workspaces',
    'GET /api/v1/workspaces',
    'GET /api/v1/workspaces/{workspaceId}',
    'POST /api/v1/workspaces/{workspaceId}/deals',
    'GET /api/v1/workspaces/{workspaceId}/deals',
    'GET /api/v1/workspaces/{workspaceId}/deals/{dealId}',
    'PATCH /api/v1/workspaces/{workspaceId}/deals/{dealId}',
    'PATCH /api/v1/workspaces/{workspaceId}/deals/{dealId}/status',
    'POST /api/v1/workspaces/{workspaceId}/deals/{dealId}/commissions',
    'GET /api/v1/workspaces/{workspaceId}/commissions',
    'GET /api/v1/workspaces/{workspaceId}/commissions/{arrangementId}',
    'PATCH /api/v1/workspaces/{workspaceId}/commissions/{arrangementId}',
    'GET /api/v1/workspaces/{workspaceId}/commissions/{arrangementId}/versions',
    'POST /api/v1/workspaces/{workspaceId}/commissions/{arrangementId}/confirm',
  ];

  assert.deepEqual(
    documented.sort(),
    registeredEndpoints.sort(),
  );
});
