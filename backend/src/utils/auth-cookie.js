const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const COOKIE_PATH = '/';

function getAuthenticationCookieSettings(frontendUrl, nodeEnv) {
  if (typeof frontendUrl !== 'string' || frontendUrl.length === 0) {
    throw new TypeError('A frontend origin is required for authentication.');
  }

  let url;
  try {
    url = new URL(frontendUrl);
  } catch {
    throw new TypeError('The frontend origin must be a valid URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('The frontend origin must use HTTP or HTTPS.');
  }

  const isLoopbackFrontend = [
    'localhost',
    '127.0.0.1',
    '[::1]',
  ].includes(url.hostname);
  const secureMode = !(
    nodeEnv === 'development' &&
    url.protocol === 'http:' &&
    isLoopbackFrontend
  );
  if (secureMode && new URL(url.origin).protocol !== 'https:') {
    throw new TypeError(
      'Secure authentication cookies require an HTTPS frontend.',
    );
  }

  return {
    frontendOrigin: url.origin,
    secureMode,
  };
}

function getAuthCookieNames(secureMode) {
  return secureMode
    ? {
        session: '__Host-ricoz_session',
        csrf: '__Host-ricoz_csrf',
      }
    : {
        session: 'ricoz_session_dev',
        csrf: 'ricoz_csrf_dev',
      };
}

function readCookie(req, name) {
  const header = req.get('Cookie');
  if (typeof header !== 'string') {
    return null;
  }

  const values = [];
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) {
      continue;
    }

    values.push(part.slice(separator + 1).trim());
  }

  if (values.length !== 1 || !TOKEN_PATTERN.test(values[0])) {
    return null;
  }

  return values[0];
}

function serializeCookie(name, value, { httpOnly, secure, maxAge, expired }) {
  const sameSite = secure ? 'None' : 'Lax';
  const parts = [`${name}=${value}`, `Path=${COOKIE_PATH}`, `SameSite=${sameSite}`];
  if (httpOnly) {
    parts.push('HttpOnly');
  }
  if (secure) {
    parts.push('Secure');
  }
  if (expired) {
    parts.push('Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  } else if (Number.isInteger(maxAge) && maxAge >= 0) {
    parts.push(`Max-Age=${maxAge}`);
  }

  return parts.join('; ');
}

function setAuthenticationCookies(res, {
  sessionSecret,
  csrfToken,
  secureMode,
  maxAgeSeconds,
}) {
  const names = getAuthCookieNames(secureMode);
  res.append(
    'Set-Cookie',
    serializeCookie(names.session, sessionSecret, {
      httpOnly: true,
      secure: secureMode,
      maxAge: maxAgeSeconds,
    }),
  );
  res.append(
    'Set-Cookie',
    serializeCookie(names.csrf, csrfToken, {
      httpOnly: false,
      secure: secureMode,
      maxAge: maxAgeSeconds,
    }),
  );
}

function clearAuthenticationCookies(res, secureMode) {
  const names = getAuthCookieNames(secureMode);
  res.append(
    'Set-Cookie',
    serializeCookie(names.session, '', {
      httpOnly: true,
      secure: secureMode,
      expired: true,
    }),
  );
  res.append(
    'Set-Cookie',
    serializeCookie(names.csrf, '', {
      httpOnly: false,
      secure: secureMode,
      expired: true,
    }),
  );
}

module.exports = {
  clearAuthenticationCookies,
  getAuthenticationCookieSettings,
  getAuthCookieNames,
  readCookie,
  setAuthenticationCookies,
};
