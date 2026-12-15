import type { AuthCopy } from './shape';

/** Dutch translation of the auth copy. Must match `en.ts` key for key. */
export const nl: AuthCopy = {
  brand: 'LexiSync',
  nav: {
    dashboard: 'Dashboard',
    signIn: 'Inloggen',
    getStarted: 'Aan de slag',
    openDashboard: 'Dashboard openen',
  },
  title: 'Inloggen',
  subtitle: 'Gebruik je werkaccount om projecten, API-keys en gepubliceerde catalogi te beheren.',
  bootstrapTitle: 'Platformbeheerder aanmaken',
  bootstrapSubtitle:
    'Er zijn nog geen accounts. Deze eerste gebruiker wordt platformbeheerder (self-host).',
  loadingProviders: 'Inlogopties laden…',
  alreadyIn: 'Al ingelogd — doorsturen…',
  providersUnavailable: 'Inlogopties zijn niet beschikbaar ({{status}}).',
  providersFailed: 'Kan de inlogopties niet laden.',
  retryFailed: 'Opnieuw proberen is mislukt.',
  retry: 'Opnieuw proberen',
  name: 'Naam',
  email: 'E-mail',
  password: 'Wachtwoord',
  working: 'Even geduld…',
  createAdmin: 'Beheerdersaccount aanmaken',
  createAccount: 'Account aanmaken',
  signIn: 'Inloggen',
  forgotPassword: 'Wachtwoord vergeten?',
  needAccount: 'Nog geen account? Registreren',
  haveAccount: 'Al een account? Inloggen',
  adminCreatesAccounts:
    'Accounts worden aangemaakt door een platformbeheerder. Neem contact op met je beheerder als je toegang nodig hebt.',
  orOauth: 'of ga verder met',
  continueGoogle: 'Doorgaan met Google',
  continueGithub: 'Doorgaan met GitHub',
  continueMicrosoft: 'Doorgaan met Microsoft',
  noAuthConfigured:
    'Geen inlogproviders ingesteld. Stel OAuth-env-variabelen in of zet LOCAL_AUTH aan voor self-host.',
  footerNote:
    'Door verder te gaan ga je ermee akkoord LexiSync voor je organisatie te gebruiken. API-toegang gebruikt nog steeds sk_ / pub_ keys — inloggen op het dashboard staat daar los van.',
  loginFailed: 'Inloggen is mislukt.',
  error: {
    generic: 'Inlogfout: {{code}}',
    invalid_credentials: 'Onjuist e-mailadres of wachtwoord.',
    local_auth_disabled: 'Inloggen met e-mail en wachtwoord is uitgeschakeld op deze instantie.',
    oauth_only_account: 'Dit account logt in via een externe provider.',
    invalid_email: 'Vul een geldig e-mailadres in.',
    password_too_short: 'Het wachtwoord is te kort.',
    email_taken: 'Er bestaat al een account met dit e-mailadres.',
    signup_closed: 'Vraag een platformbeheerder om je account aan te maken.',
    rate_limited: 'Te veel pogingen. Probeer het later opnieuw.',
    login_failed: 'Inloggen is mislukt.',
    'Invalid JSON': 'Ongeldig verzoek.',
    register_failed: 'Registreren is mislukt.',
  },
  forgot: {
    title: 'Wachtwoord vergeten',
    intro:
      'Vul je e-mailadres in. Als het bij een account hoort, sturen we een link om een nieuw wachtwoord te kiezen.',
    submit: 'Stuur resetlink',
    sent: 'Als dit e-mailadres bij een account hoort, is er een resetlink verstuurd.',
    noEmail: 'Geen e-mail ontvangen? Vraag je beheerder om een resetlink.',
    back: 'Terug naar inloggen',
  },
  reset: {
    title: 'Nieuw wachtwoord instellen',
    newPassword: 'Nieuw wachtwoord',
    confirmPassword: 'Herhaal nieuw wachtwoord',
    submit: 'Wachtwoord opslaan',
    mismatch: 'De wachtwoorden zijn niet gelijk.',
    invalidToken: 'Deze resetlink is ongeldig, verlopen of al gebruikt. Vraag een nieuwe link aan.',
    passwordInvalid: 'Kies een wachtwoord van 8 tot 200 tekens.',
    failed: 'Opslaan is mislukt. Probeer het opnieuw.',
    done: 'Je wachtwoord is gewijzigd. Je bent overal uitgelogd; log opnieuw in met je nieuwe wachtwoord.',
    toLogin: 'Naar inloggen',
  },
  mail: {
    subject: 'LexiSync: wachtwoord opnieuw instellen',
    intro: 'Je hebt gevraagd om je LexiSync-wachtwoord opnieuw in te stellen.',
    openLink: 'Open deze link binnen 60 minuten om een nieuw wachtwoord te kiezen:',
    ignore:
      'Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren; je wachtwoord blijft hetzelfde.',
  },
  invite: {
    role: {
      owner: 'eigenaar',
      admin: 'beheerder',
      member: 'lid',
    },
    mail: {
      subject: '{{inviter}} heeft je uitgenodigd voor {{org}} op LexiSync',
      intro: '{{inviter}} heeft je uitgenodigd voor {{org}} op LexiSync, met de rol {{role}}.',
      openLink:
        'Open deze link binnen 7 dagen om de uitnodiging te accepteren. De link werkt één keer:',
      ignore: 'Ken je {{inviter}} niet of verwachtte je dit niet? Dan kun je deze e-mail negeren.',
    },
  },
};
