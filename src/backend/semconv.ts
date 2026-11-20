/**
 * Incubating (not yet stable) attributes of the OpenTelemetry semantic conventions 1.45.0.
 *
 * As recommended by `@opentelemetry/semantic-conventions`, incubating attributes are copied into the
 * project instead of being imported from the `incubating` entry point, which may break in minor releases.
 * Stable attributes should be imported from `@opentelemetry/semantic-conventions` directly.
 */

/**
 * Name of the host. On Unix systems, it may contain what the hostname command returns,
 * or the fully qualified hostname, or another name specified by the user.
 */
export const ATTR_HOST_NAME = 'host.name' as const;

/**
 * Available IP addresses of the host, excluding loopback interfaces.
 * IPv4 addresses MUST be specified in dotted-quad notation. IPv6 addresses MUST be specified in RFC 5952 format.
 */
export const ATTR_HOST_IP = 'host.ip' as const;
