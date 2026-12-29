export type ListingSourceDomainStatus =
  "active" | "conditional" | "candidate" | "discovered" | "excluded";

export interface ListingSourceDomain {
  id: string;
  domain: string;
  label: string;
  status: ListingSourceDomainStatus;
  homepage_url: string;
  note: string;
}

export const LISTING_SOURCE_CATALOG_VERSION = "2026-12-29.1";

export const LISTING_SOURCE_DOMAINS: readonly ListingSourceDomain[] = [
  {
    id: "alma_immobilier",
    domain: "alma-immobilier.com",
    label: "Alma Immobilier",
    status: "candidate",
    homepage_url: "https://www.alma-immobilier.com/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "alexandre_gouin",
    domain: "alexandregouinimmobilier.com",
    label: "Alexandre Gouin Conseil Immobilier",
    status: "candidate",
    homepage_url: "https://www.alexandregouinimmobilier.com/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "agencessaintferdinand",
    domain: "agencessaintferdinand.com",
    label: "Saint Ferdinand Immobilier",
    status: "active",
    homepage_url: "https://www.agencessaintferdinand.com/",
    note: "Pages publiques vérifiées ; usage personnel et conditions du site à respecter.",
  },
  {
    id: "barnes",
    domain: "barnes-international.com",
    label: "Barnes International",
    status: "active",
    homepage_url:
      "https://www.barnes-international.com/fr/vente/france/paris.html",
    note: "Page générale de vente parisienne vérifiée.",
  },
  {
    id: "belles_adresses",
    domain: "belles-adresses.com",
    label: "Belles Adresses",
    status: "active",
    homepage_url: "https://www.belles-adresses.com/",
    note: "Pages publiques vérifiées.",
  },
  {
    id: "bellesdemeures",
    domain: "bellesdemeures.com",
    label: "Belles Demeures",
    status: "conditional",
    homepage_url: "https://www.bellesdemeures.com/",
    note: "La fiche testée a répondu HTTP 403 ; ne pas contourner le blocage.",
  },
  {
    id: "br_immo",
    domain: "br-immo.fr",
    label: "BR Immobilier",
    status: "candidate",
    homepage_url: "https://www.br-immo.fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "century21_paris",
    domain: "century21-paris.fr",
    label: "CENTURY 21 Paris Fine Homes & Estates",
    status: "candidate",
    homepage_url: "https://century21-paris.fr/fine-homes-estates/",
    note: "Réseau à qualifier par l’agent externe.",
  },
  {
    id: "christies",
    domain: "christiesrealestate.com",
    label: "Christie’s International Real Estate",
    status: "candidate",
    homepage_url:
      "https://www.christiesrealestate.com/fr/homes-for-sale/france/paris/3/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "coldwell_banker",
    domain: "coldwellbankerprestige.fr",
    label: "Coldwell Banker Paris Prestige",
    status: "candidate",
    homepage_url: "https://www.coldwellbankerprestige.fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "consultants",
    domain: "consultants-immobilier.com",
    label: "Consultants Immobilier",
    status: "active",
    homepage_url: "https://www.consultants-immobilier.com/nos-annonces/",
    note: "Page générale d’annonces vérifiée.",
  },
  {
    id: "csa_ori",
    domain: "csa-ori.com",
    label: "Étude immobilière ORI",
    status: "candidate",
    homepage_url: "https://www.csa-ori.com/",
    note: "Inventaire public à qualifier par l’agent externe.",
  },
  {
    id: "david_matton",
    domain: "davidmattonimmobilier.com",
    label: "David Matton Immobilier",
    status: "conditional",
    homepage_url: "https://www.davidmattonimmobilier.com/achat",
    note: "Certaines valeurs étaient « En cours » sur la fiche testée ; ne pas les inventer.",
  },
  {
    id: "danielfeau",
    domain: "danielfeau.com",
    label: "Daniel Féau",
    status: "candidate",
    homepage_url: "https://danielfeau.com/fr/acheter/paris/appartements",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "deferla",
    domain: "deferla.com",
    label: "De Ferla",
    status: "conditional",
    homepage_url: "https://www.deferla.com/bien",
    note: "Des champs dynamiques et l’absence de liens exploitables ont été observés.",
  },
  {
    id: "district_immo",
    domain: "district-immo.com",
    label: "District Immo",
    status: "candidate",
    homepage_url: "https://www.district-immo.com/en/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "elliman",
    domain: "elliman.fr",
    label: "Douglas Elliman Paris",
    status: "candidate",
    homepage_url: "https://www.elliman.fr/agences/douglas-elliman-paris/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "engelvoelkers",
    domain: "engelvoelkers.com",
    label: "Engel & Völkers Paris",
    status: "candidate",
    homepage_url: "https://www.engelvoelkers.com/fr/fr/shops/paris",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "era",
    domain: "eraimmobilier.com",
    label: "ERA Batignolles",
    status: "candidate",
    homepage_url:
      "https://www.eraimmobilier.com/agence-immobiliere-paris-17-334",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "estate_in_paris",
    domain: "estate-in-paris.fr",
    label: "Estate in Paris",
    status: "candidate",
    homepage_url: "https://estate-in-paris.fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "fairway",
    domain: "fairwayluxuryrealestate.com",
    label: "Fairway Luxury Real Estate",
    status: "candidate",
    homepage_url: "https://fairwayluxuryrealestate.com/fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "gensdeconfiance",
    domain: "gensdeconfiance.com",
    label: "Gens de Confiance",
    status: "conditional",
    homepage_url: "https://gensdeconfiance.com/",
    note: "La fiche testée a répondu HTTP 403 ; ne pas contourner le blocage.",
  },
  {
    id: "henri_james",
    domain: "henri-james.com",
    label: "Henri James",
    status: "active",
    homepage_url: "https://www.henri-james.com/",
    note: "Pages publiques vérifiées.",
  },
  {
    id: "john_taylor",
    domain: "john-taylor.com",
    label: "John Taylor",
    status: "active",
    homepage_url: "https://www.john-taylor.com/france/sale/paris/",
    note: "Page générale de vente parisienne vérifiée.",
  },
  {
    id: "junot",
    domain: "junot.fr",
    label: "Junot",
    status: "candidate",
    homepage_url: "https://www.junot.fr/fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "knight_frank",
    domain: "knightfrank.com",
    label: "Knight Frank",
    status: "candidate",
    homepage_url: "https://www.knightfrank.com/property-for-sale/france/paris",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "laforet",
    domain: "laforet.com",
    label: "Laforêt",
    status: "conditional",
    homepage_url: "https://www.laforet.com/",
    note: "L’URL candidate a présenté une liste plutôt qu’une fiche structurée.",
  },
  {
    id: "agence_de_paris",
    domain: "lagencedeparis.com",
    label: "L’Agence de Paris",
    status: "candidate",
    homepage_url: "https://www.lagencedeparis.com/fr/immobilier-prestige/biens",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "lux_residence",
    domain: "lux-residence.com",
    label: "Lux Residence",
    status: "conditional",
    homepage_url: "https://www.lux-residence.com/",
    note: "La fiche testée a répondu HTTP 403 ; ne pas contourner le blocage.",
  },
  {
    id: "marceau_realty",
    domain: "marceaurealty.com",
    label: "Marceau Realty",
    status: "candidate",
    homepage_url: "https://www.marceaurealty.com/",
    note: "Inventaire public à qualifier par l’agent externe.",
  },
  {
    id: "mayainvestimmo",
    domain: "mayainvestimmo.com",
    label: "Mayainvestimmo",
    status: "candidate",
    homepage_url: "https://www.mayainvestimmo.com/vente/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "moriss",
    domain: "morissimmobilier.com",
    label: "Moriss Immobilier",
    status: "active",
    homepage_url: "https://www.morissimmobilier.com/",
    note: "Pages publiques vérifiées.",
  },
  {
    id: "new_auteuil",
    domain: "new-auteuil-immobilier.fr",
    label: "CENTURY 21 Auteuil Immobilier",
    status: "candidate",
    homepage_url: "https://new-auteuil-immobilier.fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "nestenn",
    domain: "nestenn.com",
    label: "Nestenn Paris 17 Batignolles",
    status: "candidate",
    homepage_url: "https://nestenn.com/vente/paris-17-75017",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "normann",
    domain: "normannimmobilier.fr",
    label: "Normann Immobilier",
    status: "active",
    homepage_url: "https://normannimmobilier.fr/fr/nos-offres",
    note: "Page générale d’offres vérifiée.",
  },
  {
    id: "orpi",
    domain: "orpi.com",
    label: "Orpi Nouallet Paris 17",
    status: "candidate",
    homepage_url: "https://www.orpi.com/noualletparis17/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "paris_luxury_homes",
    domain: "parisluxuryhomes.fr",
    label: "Paris Luxury Homes",
    status: "candidate",
    homepage_url:
      "https://www.parisluxuryhomes.fr/annonces/transaction/vente.html",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "paris_ouest_sothebys",
    domain: "parisouest-sothebysrealty.com",
    label: "Paris Ouest Sotheby’s",
    status: "candidate",
    homepage_url: "https://www.parisouest-sothebysrealty.com/fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "patrice_besse",
    domain: "patrice-besse.com",
    label: "Patrice Besse",
    status: "active",
    homepage_url: "https://www.patrice-besse.com/",
    note: "Page générale et fiches publiques vérifiées.",
  },
  {
    id: "proprietes_parisiennes_sothebys",
    domain: "proprietesparisiennes-sothebysrealty.com",
    label: "Propriétés Parisiennes Sotheby’s",
    status: "candidate",
    homepage_url: "https://www.proprietesparisiennes-sothebysrealty.com/fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "residences_immobilier",
    domain: "residences-immobilier.com",
    label: "Résidences Immobilier",
    status: "conditional",
    homepage_url: "https://www.residences-immobilier.com/",
    note: "Un challenge navigateur a été présenté ; aucun contournement.",
  },
  {
    id: "sdelagrandiere",
    domain: "sdelagrandiere.fr",
    label: "S de La Grandière",
    status: "candidate",
    homepage_url: "https://www.sdelagrandiere.fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "seloger",
    domain: "seloger.com",
    label: "SeLoger",
    status: "conditional",
    homepage_url: "https://www.seloger.com/",
    note: "Les pages testées ont répondu HTTP 403 ; ne pas contourner le blocage.",
  },
  {
    id: "share_google",
    domain: "share.google",
    label: "Google Share",
    status: "excluded",
    homepage_url: "https://share.google/",
    note: "Redirecteur exclu : ce n’est pas une source immobilière.",
  },
  {
    id: "thomas_daquin",
    domain: "thomasdaquin.com",
    label: "Thomas d’Aquin Immobilier",
    status: "candidate",
    homepage_url: "https://thomasdaquin.com/fr/",
    note: "Agence supplémentaire à qualifier par l’agent externe.",
  },
  {
    id: "ulys",
    domain: "ulys.immo",
    label: "ULYS Immobilier Paris 17",
    status: "candidate",
    homepage_url: "https://www.ulys.immo/agence-immobiliere-paris-17/",
    note: "Inventaire public à qualifier par l’agent externe.",
  },
  {
    id: "bienici",
    domain: "bienici.com",
    label: "Bien’ici",
    status: "conditional",
    homepage_url: "https://www.bienici.com/",
    note: "La réponse testée était un shell sans données de fiche exploitables.",
  },
  {
    id: "idealista",
    domain: "idealista.fr",
    label: "Idealista",
    status: "conditional",
    homepage_url: "https://www.idealista.fr/",
    note: "Les pages testées ont répondu HTTP 403 ; ne pas contourner le blocage.",
  },
];

export interface ListingSourceDomainInventory {
  domains: readonly string[];
  invalidUrlCount?: number;
}

export interface ListingSourceDomainOptions {
  includeCandidates?: boolean;
  taniere?: ListingSourceDomainInventory;
}

export function normalizeListingSourceDomain(value: string): string | null {
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const hostname = url.hostname
      .toLowerCase()
      .replace(/\.$/, "")
      .replace(/^www\./, "");
    return hostname || null;
  } catch {
    return null;
  }
}

export function listListingSourceDomains({
  includeCandidates = false,
  taniere = { domains: [] },
}: ListingSourceDomainOptions = {}) {
  const taniereDomains = new Set(
    taniere.domains
      .map((domain) => normalizeListingSourceDomain(domain))
      .filter((domain): domain is string => domain !== null),
  );
  const cataloguedDomains = new Set(
    LISTING_SOURCE_DOMAINS.map((source) => source.domain),
  );
  const sources = LISTING_SOURCE_DOMAINS.filter((source) => {
    const present = taniereDomains.has(source.domain);
    return (
      source.status !== "excluded" &&
      (includeCandidates || source.status !== "candidate" || present)
    );
  }).map((source) => ({
    ...source,
    origin: "parameterized" as const,
    present_in_taniere: taniereDomains.has(source.domain),
  }));
  const discovered = [...taniereDomains]
    .sort((left, right) => left.localeCompare(right))
    .filter((domain) => !cataloguedDomains.has(domain))
    .map((domain) => ({
      id: `taniere_${domain.replace(/[^a-z0-9]+/g, "_")}`,
      domain,
      label: domain,
      status: "discovered" as const,
      homepage_url: `https://${domain}/`,
      note: "Domaine présent dans les URL de biens Taniere, non vérifié dans le catalogue paramétré.",
      origin: "taniere" as const,
      present_in_taniere: true,
    }));
  const merged = [...sources, ...discovered].sort((left, right) =>
    left.domain.localeCompare(right.domain),
  );
  return {
    catalog_version: LISTING_SOURCE_CATALOG_VERSION,
    mode: "external_agent",
    collected_by_taniere: false,
    instructions:
      "Utiliser ses propres outils de recherche pour explorer ces domaines. Ne pas contourner CAPTCHA, authentification, challenge, quota ou conditions du site. Taniere ne collecte aucune annonce pour cet outil.",
    domains: merged.map((source) => source.domain),
    sources: merged,
    added_from_taniere: discovered.map((source) => source.domain),
    ignored_invalid_url_count: taniere.invalidUrlCount ?? 0,
  };
}
