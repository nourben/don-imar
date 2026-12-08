// Configuration publique du site (ces deux valeurs ne sont PAS secrètes :
// la clé publique ne donne accès qu'à ce que la base autorise explicitement).
// Tant qu'elles sont vides, les pages équipe tournent en MODE DÉMO avec des dons fictifs
// et le formulaire de don n'enregistre rien (simulation).
window.CONFIG = {
  SUPABASE_URL: "https://xmurdzwuiwexxuztfukg.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_7BQufBVyq5Y8Kaf4aaU6Og_JxCic0Uq",   // clé « publishable » (remplace l'ancienne clé anon)
  RELECTURE_SECONDES: 30,   // filet de sécurité en plus du temps réel
  PAIEMENT_EN_LIGNE: false, // false = mode manuel : la carte se paie sur le terminal d'un bénévole (pas de SumUp en ligne)
};
