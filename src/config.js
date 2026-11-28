// Outlook sign-in (public client, PKCE: no secret is stored in the app).
// Paste the Application (client) ID of your Azure app registration. It is not a secret.
// Setup in Azure portal > App registrations > your app:
//   1. Authentication > Add a platform > "Mobile and desktop applications" > add redirect URI  http://localhost
//   2. Authentication > Advanced settings > "Allow public client flows" = Yes
//   3. API permissions: Microsoft Graph > Delegated > Calendars.Read (and offline_access)
//   4. Supported account types must match the accounts you sign in with (personal and/or work).
module.exports = {
  MS_CLIENT_ID: 'PASTE_AZURE_CLIENT_ID_HERE',
  MS_TENANT: 'common',   // 'common' = work + personal. Use 'consumers' or your tenant ID to narrow it.
};
