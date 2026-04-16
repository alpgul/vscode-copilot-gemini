// Gemini OAuth Constants
export const GEMINI_OAUTH_CLIENT_ID = '681255809395-oo8ft2oprdrnp9e3aqf6av3hmdib135j.apps.googleusercontent.com';
export const GEMINI_OAUTH_CLIENT_SECRET = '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';
export const GEMINI_OAUTH_REDIRECT_URI = 'http://localhost:44163/oauth2redirect';
export const GEMINI_OAUTH_SCOPE = [
    'https://www.googleapis.com/auth/cloud-platform',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile'
].join(' ');


export const CREDENTIALS_SECRET_KEY = 'gemini.oauth.credentials';
export const REFRESH_BUFFER_MS = 30_000;