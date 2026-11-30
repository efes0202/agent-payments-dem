/**
 * Nep-dataset "Belgische bedrijfsdata per opvraging".
 * Fictieve records, alleen bedoeld om een betaalde lookup te demonstreren.
 * Geen echte KBO-data.
 */
export interface CompanyRecord {
  naam: string;
  ondernemingsnummer: string;
  stad: string;
  sector: string;
  werknemers: number;
  omzetklasse: string;
  opgericht: number;
}

export const CATALOG: CompanyRecord[] = [
  {
    naam: "Koffiehuis Antwerpen BV",
    ondernemingsnummer: "BE0123.456.789",
    stad: "Antwerpen",
    sector: "Horeca",
    werknemers: 12,
    omzetklasse: "€500k–€1m",
    opgericht: 2014,
  },
  {
    naam: "Noordzee Data NV",
    ondernemingsnummer: "BE0456.789.012",
    stad: "Oostende",
    sector: "IT / data",
    werknemers: 48,
    omzetklasse: "€2m–€5m",
    opgericht: 2018,
  },
  {
    naam: "Schelde Logistics BV",
    ondernemingsnummer: "BE0789.012.345",
    stad: "Gent",
    sector: "Logistiek",
    werknemers: 230,
    omzetklasse: "€20m–€50m",
    opgericht: 2001,
  },
];

export function findCompany(query: string): CompanyRecord | undefined {
  const q = query.trim().toLowerCase();
  return CATALOG.find(
    (c) =>
      c.naam.toLowerCase().includes(q) ||
      c.ondernemingsnummer.replace(/\./g, "").toLowerCase().includes(q.replace(/\./g, "")),
  );
}

export function catalogSummary(): { naam: string; ondernemingsnummer: string; stad: string }[] {
  return CATALOG.map(({ naam, ondernemingsnummer, stad }) => ({
    naam,
    ondernemingsnummer,
    stad,
  }));
}
