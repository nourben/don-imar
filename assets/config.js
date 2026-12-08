// Configuration publique du site (ces deux valeurs ne sont PAS secrètes :
// la clé « anon » ne donne accès qu'à ce que la base autorise explicitement).
// Tant qu'elles sont vides, les pages équipe tournent en MODE DÉMO avec des dons fictifs.
window.CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  RELECTURE_SECONDES: 30,   // filet de sécurité en plus du temps réel
};
