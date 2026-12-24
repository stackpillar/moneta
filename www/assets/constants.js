/**
 * Moneta — Application constants
 * @module constants
 * @description Centralized constants to avoid magic numbers and strings
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  /** @constant {number} PBKDF2_ITERATIONS - PBKDF2 iterations for key derivation */
  const PBKDF2_ITERATIONS = 250000;

  /** @constant {number} SYNC_INTERVAL_MS - Periodic sync interval (60 seconds) */
  const SYNC_INTERVAL_MS = 60000;

  /** @constant {number} FETCH_TIMEOUT_MS - Network request timeout in milliseconds */
  const FETCH_TIMEOUT_MS = 10000;

  /** @constant {number} MS_DAY - Milliseconds in one day */
  const MS_DAY = 86400000;

  /** @constant {number} DEFAULT_LEAD_DAYS - Default lead days for due date warnings */
  const DEFAULT_LEAD_DAYS = 3;

  /** @constant {string} DEFAULT_DAILY_AFTER - Default time for daily reminder */
  const DEFAULT_DAILY_AFTER = '14:00';

  /** @constant {string} DEFAULT_INSIGHT_AT - Default time for daily insight */
  const DEFAULT_INSIGHT_AT = '08:00';

  /** @constant {string} DEFAULT_QUIET_FROM - Default quiet hours start */
  const DEFAULT_QUIET_FROM = '21:30';

  /** @constant {string} DEFAULT_QUIET_TO - Default quiet hours end */
  const DEFAULT_QUIET_TO = '07:00';

  /** @constant {number} DEFAULT_VOLUME - Default notification volume (0-1) */
  const DEFAULT_VOLUME = 0.7;

  /** @constant {boolean} DEFAULT_SOUND - Default sound enabled */
  const DEFAULT_SOUND = true;

  /** @constant {boolean} DEFAULT_VIBRATE - Default vibration enabled */
  const DEFAULT_VIBRATE = true;

  /** @constant {boolean} DEFAULT_OS_NOTIFICATIONS - Default OS notifications enabled */
  const DEFAULT_OS_NOTIFICATIONS = true;

  /** @constant {boolean} DEFAULT_BACKGROUND - Default background mode */
  const DEFAULT_BACKGROUND = false;

  /** @constant {boolean} DEFAULT_ENABLED - Default notifications enabled */
  const DEFAULT_ENABLED = true;

  /** @constant {string} NOTIFICATION_CHANNEL_ID - Android notification channel ID */
  const NOTIFICATION_CHANNEL_ID = 'moneta-alerts';

  /** @constant {string} NOTIFICATION_BADGE_ID - Android badge notification ID */
  const NOTIFICATION_BADGE_ID = '999990';

  /** @constant {string} NOTIFICATION_BADGE_SUMMARY_ID - Badge summary notification ID */
  const NOTIFICATION_BADGE_SUMMARY_ID = '999991';

  /** @constant {string} NOTIFICATION_SMALL_ICON - Android notification small icon */
  const NOTIFICATION_SMALL_ICON = 'ic_stat_moneta';

  /** @constant {string} VAULT_TABLE - Supabase table name for vaults */
  const VAULT_TABLE = 'moneta_vaults';

  /** @constant {string} MANIFEST_ROW - Manifest row ID */
  const MANIFEST_ROW = 'update-manifest';

  /** @constant {string} VAULT_ID_PREFIX - Vault ID prefix */
  const VAULT_ID_PREFIX = 'moneta:vault:v1:';

  /** @constant {string} SALT_PREFIX - Salt prefix */
  const SALT_PREFIX = 'moneta:salt:v1:';

  /** @constant {number} AES_KEY_LENGTH - AES key length in bits */
  const AES_KEY_LENGTH = 256;

  /** @constant {number} GCM_TAG_BITS - GCM authentication tag bits */
  const GCM_TAG_BITS = 128;

  /** @constant {number} AES_IV_LENGTH - AES-GCM IV length in bytes */
  const AES_IV_LENGTH = 12;

  /** @constant {string} AES_GCM_ALGORITHM - AES-GCM algorithm name */
  const AES_GCM_ALGORITHM = 'AES-GCM';

  M.Constants = {
    PBKDF2_ITERATIONS, SYNC_INTERVAL_MS, FETCH_TIMEOUT_MS, MS_DAY,
    DEFAULT_LEAD_DAYS, DEFAULT_DAILY_AFTER, DEFAULT_INSIGHT_AT,
    DEFAULT_QUIET_FROM, DEFAULT_QUIET_TO, DEFAULT_VOLUME,
    DEFAULT_SOUND, DEFAULT_VIBRATE, DEFAULT_OS_NOTIFICATIONS,
    DEFAULT_BACKGROUND, DEFAULT_ENABLED,
    NOTIFICATION_CHANNEL_ID, NOTIFICATION_BADGE_ID, NOTIFICATION_BADGE_SUMMARY_ID,
    NOTIFICATION_SMALL_ICON,
    VAULT_TABLE, MANIFEST_ROW, VAULT_ID_PREFIX, SALT_PREFIX,
    AES_KEY_LENGTH, GCM_TAG_BITS, AES_IV_LENGTH, AES_GCM_ALGORITHM,
  };
})(window.M);