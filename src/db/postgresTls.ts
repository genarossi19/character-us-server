import { readFileSync } from "node:fs";
import type { ConnectionOptions } from "node:tls";

export function postgresTlsConfig(connectionString: string, trustedCa?: string) {
  const url = new URL(connectionString);
  const params = url.searchParams;
  const rootCert = params.get("sslrootcert");
  const clientCert = params.get("sslcert");
  const clientKey = params.get("sslkey");
  const ca = trustedCa?.trim().replace(/\\n/g, "\n") || (rootCert ? readFileSync(rootCert, "utf8") : undefined);

  // Sequelize can replace dialectOptions.ssl with values parsed from the URI.
  for (const name of ["ssl", "sslmode", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat"]) {
    params.delete(name);
  }

  const ssl: ConnectionOptions = { rejectUnauthorized: true };
  if (ca) ssl.ca = ca;
  if (clientCert) ssl.cert = readFileSync(clientCert);
  if (clientKey) ssl.key = readFileSync(clientKey);
  return { connectionString: url.toString(), ssl };
}
