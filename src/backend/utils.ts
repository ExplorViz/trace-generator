import { hostname, networkInterfaces } from 'os';

/**
 * Takes any string and converts the first character to uppercase
 * @param text Any string of which the first character should be capitalized
 * @returns The input string, but the first character is capitalized (if applicable)
 */
export function capitalizeString(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Check whether the passed string represents a number (and does not merely contain one)
 * @param numStr String for which to check whether it is of a number
 * @returns true if the string in its entirety represents a number, false otherwise
 */
export function isValidNumber(numStr: string): boolean {
  return !isNaN(Number(numStr)) && !isNaN(parseFloat(numStr));
}

/**
 * Check whether the passed string represents an integer (and does not merely contain one)
 * @param numStr String for which to check whether it is of an integer
 * @returns true if the string in its entirety represents an integer, false otherwise
 */
export function isValidInteger(numStr: string): boolean {
  return isValidNumber(numStr) && Number.isInteger(parseFloat(numStr));
}

/**
 * Turn any given string into a valid Java identifier.
 * Removes invalid characters and trims numbers from start of string.
 * Any allowed non-ASCII characters are not accounted for and get removed.
 * @param identifier String to turn into a valid identifier
 * @returns Sanitized input string if it is a valid identifier, otherwise a fallback string
 */
export function sanitizeJavaIdentifier(identifier: string) {
  const JAVA_RESERVED_TOKENS = [
    'abstract',
    'continue',
    'for',
    'new',
    'switch',
    'assert',
    'default',
    'if',
    'package',
    'synchronized',
    'boolean',
    'do',
    'goto',
    'private',
    'this',
    'break',
    'double',
    'implements',
    'protected',
    'throw',
    'byte',
    'else',
    'import',
    'public',
    'throws',
    'case',
    'enum',
    'instanceof',
    'return',
    'transient',
    'catch',
    'extends',
    'int',
    'short',
    'try',
    'char',
    'final',
    'interface',
    'static',
    'void',
    'class',
    'finally',
    'long',
    'strictfp',
    'volatile',
    'const',
    'float',
    'native',
    'super',
    'while',
    'true',
    'false',
    'null',
  ];
  const IDENTIFIER_FALLBACK = 'fallbackIdentifier';
  let cleanedIdentifier = identifier.replace(/[^0-9a-z_$]/gi, ''); // Remove non-alphanumeric characters
  cleanedIdentifier = cleanedIdentifier.replace(/^[0-9]+/, ''); // Trim any numbers at beginning of identifier
  const isValidIdentifier: boolean = !JAVA_RESERVED_TOKENS.includes(cleanedIdentifier) && cleanedIdentifier != '';
  return isValidIdentifier ? cleanedIdentifier : IDENTIFIER_FALLBACK;
}

/**
 * Return the hostname of the executing machine
 * @returns
 */
export function getHostname(): string {
  return hostname();
}

/**
 * Find all IP addresses of the host, excluding loopback interfaces, as specified for the `host.ip`
 * resource attribute of the OpenTelemetry semantic conventions
 * @returns IPv4 addresses in dotted-quad notation and IPv6 addresses in RFC 5952 format
 */
export function getHostIPs(): Array<string> {
  const addresses = Object.values(networkInterfaces())
    .flatMap((netInfo) => netInfo ?? [])
    .filter((net) => !net.internal)
    .map((net) => net.address)
    .filter((address) => !isLinkLocalAddress(address));
  // Several interfaces may share an address
  return [...new Set(addresses)];
}

/**
 * Link-local addresses (169.254.0.0/16, fe80::/10) are only valid on a single network link and
 * are ambiguous without their zone, so they do not help to identify the host
 */
function isLinkLocalAddress(address: string): boolean {
  return /^169\.254\./.test(address) || /^fe[89ab][0-9a-f]:/i.test(address);
}
