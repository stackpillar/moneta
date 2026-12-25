/* Moneta — every country, and the money it is spent in.

   The app is built for one person, but that person is not in one country.
   Picking a home country should set the currency, not the reverse: nobody
   remembers whether KENYA is "KES" or "KF", and a money app that guesses wrong
   on a fresh install has already lost the reader's trust.

   Money is ISO 4217, countries are ISO 3166-1 alpha-2, and each currency carries
   the number of decimals it is actually written with — the difference between
   "KES 500" and a wall of ".00". */

window.M = window.M || {};
(function (M) {
  'use strict';

  /* name · code · currency · symbol · decimals */
  const COUNTRIES = [
    /* ---------------------------------------------------------- Africa */
    { name: 'Kenya', code: 'KE', currency: 'KES', symbol: 'KSh', decimals: 2 },
    { name: 'Tanzania', code: 'TZ', currency: 'TZS', symbol: 'TSh', decimals: 2 },
    { name: 'Uganda', code: 'UG', currency: 'UGX', symbol: 'USh', decimals: 0 },
    { name: 'Rwanda', code: 'RW', currency: 'RWF', symbol: 'Fr', decimals: 0 },
    { name: 'Burundi', code: 'BI', currency: 'BIF', symbol: 'FBu', decimals: 0 },
    { name: 'Ethiopia', code: 'ET', currency: 'ETB', symbol: 'Br', decimals: 2 },
    { name: 'Eritrea', code: 'ER', currency: 'ERN', symbol: 'Nfk', decimals: 2 },
    { name: 'Somalia', code: 'SO', currency: 'SOS', symbol: 'Sh', decimals: 2 },
    { name: 'Djibouti', code: 'DJ', currency: 'DJF', symbol: 'Fdj', decimals: 0 },
    { name: 'Sudan', code: 'SD', currency: 'SDG', symbol: 'ج.س', decimals: 2 },
    { name: 'South Sudan', code: 'SS', currency: 'SSP', symbol: '£', decimals: 2 },
    { name: 'Egypt', code: 'EG', currency: 'EGP', symbol: 'E£', decimals: 2 },
    { name: 'Libya', code: 'LY', currency: 'LYD', symbol: 'ل.د', decimals: 3 },
    { name: 'Tunisia', code: 'TN', currency: 'TND', symbol: 'د.ت', decimals: 3 },
    { name: 'Algeria', code: 'DZ', currency: 'DZD', symbol: 'د.ج', decimals: 2 },
    { name: 'Morocco', code: 'MA', currency: 'MAD', symbol: 'د.م.', decimals: 2 },
    { name: 'Mauritania', code: 'MR', currency: 'MRU', symbol: 'UM', decimals: 2 },
    { name: 'Western Sahara', code: 'EH', currency: 'MAD', symbol: 'د.م.', decimals: 2 },
    { name: 'Senegal', code: 'SN', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'The Gambia', code: 'GM', currency: 'GMD', symbol: 'D', decimals: 2 },
    { name: 'Guinea-Bissau', code: 'GW', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'Guinea', code: 'GN', currency: 'GNF', symbol: 'FG', decimals: 0 },
    { name: 'Sierra Leone', code: 'SL', currency: 'SLE', symbol: 'Le', decimals: 2 },
    { name: 'Liberia', code: 'LR', currency: 'LRD', symbol: 'L$', decimals: 2 },
    { name: 'Côte d’Ivoire', code: 'CI', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'Burkina Faso', code: 'BF', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'Ghana', code: 'GH', currency: 'GHS', symbol: '₵', decimals: 2 },
    { name: 'Togo', code: 'TG', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'Benin', code: 'BJ', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'Niger', code: 'NE', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'Nigeria', code: 'NG', currency: 'NGN', symbol: '₦', decimals: 2 },
    { name: 'Cameroon', code: 'CM', currency: 'XAF', symbol: 'FCFA', decimals: 0 },
    { name: 'Chad', code: 'TD', currency: 'XAF', symbol: 'FCFA', decimals: 0 },
    { name: 'Central African Republic', code: 'CF', currency: 'XAF', symbol: 'FCFA', decimals: 0 },
    { name: 'Equatorial Guinea', code: 'GQ', currency: 'XAF', symbol: 'FCFA', decimals: 0 },
    { name: 'Gabon', code: 'GA', currency: 'XAF', symbol: 'FCFA', decimals: 0 },
    { name: 'Republic of the Congo', code: 'CG', currency: 'XAF', symbol: 'FCFA', decimals: 0 },
    { name: 'DR Congo', code: 'CD', currency: 'CDF', symbol: 'FC', decimals: 2 },
    { name: 'Angola', code: 'AO', currency: 'AOA', symbol: 'Kz', decimals: 2 },
    { name: 'Zambia', code: 'ZM', currency: 'ZMW', symbol: 'K', decimals: 2 },
    { name: 'Malawi', code: 'MW', currency: 'MWK', symbol: 'MK', decimals: 2 },
    { name: 'Mozambique', code: 'MZ', currency: 'MZN', symbol: 'MT', decimals: 2 },
    { name: 'Zimbabwe', code: 'ZW', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Botswana', code: 'BW', currency: 'BWP', symbol: 'P', decimals: 2 },
    { name: 'Namibia', code: 'NA', currency: 'NAD', symbol: 'N$', decimals: 2 },
    { name: 'South Africa', code: 'ZA', currency: 'ZAR', symbol: 'R', decimals: 2 },
    { name: 'Lesotho', code: 'LS', currency: 'LSL', symbol: 'L', decimals: 2 },
    { name: 'Eswatini', code: 'SZ', currency: 'SZL', symbol: 'E', decimals: 2 },
    { name: 'Madagascar', code: 'MG', currency: 'MGA', symbol: 'Ar', decimals: 2 },
    { name: 'Mauritius', code: 'MU', currency: 'MUR', symbol: '₨', decimals: 2 },
    { name: 'Seychelles', code: 'SC', currency: 'SCR', symbol: '₨', decimals: 2 },
    { name: 'Comoros', code: 'KM', currency: 'KMF', symbol: 'CF', decimals: 0 },
    { name: 'Cabo Verde', code: 'CV', currency: 'CVE', symbol: '$', decimals: 2 },
    { name: 'São Tomé and Príncipe', code: 'ST', currency: 'STN', symbol: 'Db', decimals: 2 },

    /* ------------------------------------------------------- Americas */
    { name: 'United States', code: 'US', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Canada', code: 'CA', currency: 'CAD', symbol: 'CA$', decimals: 2 },
    { name: 'Mexico', code: 'MX', currency: 'MXN', symbol: 'MX$', decimals: 2 },
    { name: 'Guatemala', code: 'GT', currency: 'GTQ', symbol: 'Q', decimals: 2 },
    { name: 'Belize', code: 'BZ', currency: 'BZD', symbol: 'BZ$', decimals: 2 },
    { name: 'El Salvador', code: 'SV', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Honduras', code: 'HN', currency: 'HNL', symbol: 'L', decimals: 2 },
    { name: 'Nicaragua', code: 'NI', currency: 'NIO', symbol: 'C$', decimals: 2 },
    { name: 'Costa Rica', code: 'CR', currency: 'CRC', symbol: '₡', decimals: 2 },
    { name: 'Panama', code: 'PA', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Cuba', code: 'CU', currency: 'CUP', symbol: '₱', decimals: 2 },
    { name: 'Haiti', code: 'HT', currency: 'HTG', symbol: 'G', decimals: 2 },
    { name: 'Dominican Republic', code: 'DO', currency: 'DOP', symbol: 'RD$', decimals: 2 },
    { name: 'Jamaica', code: 'JM', currency: 'JMD', symbol: 'J$', decimals: 2 },
    { name: 'Trinidad and Tobago', code: 'TT', currency: 'TTD', symbol: 'TT$', decimals: 2 },
    { name: 'Barbados', code: 'BB', currency: 'BBD', symbol: 'Bds$', decimals: 2 },
    { name: 'Bahamas', code: 'BS', currency: 'BSD', symbol: 'B$', decimals: 2 },
    { name: 'Grenada', code: 'GD', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Antigua and Barbuda', code: 'AG', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Saint Lucia', code: 'LC', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Saint Vincent and the Grenadines', code: 'VC', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Saint Kitts and Nevis', code: 'KN', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Dominica', code: 'DM', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Colombia', code: 'CO', currency: 'COP', symbol: '$', decimals: 2 },
    { name: 'Venezuela', code: 'VE', currency: 'VES', symbol: 'Bs.', decimals: 2 },
    { name: 'Ecuador', code: 'EC', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Peru', code: 'PE', currency: 'PEN', symbol: 'S/', decimals: 2 },
    { name: 'Bolivia', code: 'BO', currency: 'BOB', symbol: 'Bs', decimals: 2 },
    { name: 'Brazil', code: 'BR', currency: 'BRL', symbol: 'R$', decimals: 2 },
    { name: 'Paraguay', code: 'PY', currency: 'PYG', symbol: '₲', decimals: 0 },
    { name: 'Chile', code: 'CL', currency: 'CLP', symbol: '$', decimals: 0 },
    { name: 'Argentina', code: 'AR', currency: 'ARS', symbol: '$', decimals: 2 },
    { name: 'Uruguay', code: 'UY', currency: 'UYU', symbol: '$U', decimals: 2 },
    { name: 'Guyana', code: 'GY', currency: 'GYD', symbol: 'G$', decimals: 2 },
    { name: 'Suriname', code: 'SR', currency: 'SRD', symbol: 'Sr$', decimals: 2 },

    /* --------------------------------------------------------- Europe */
    { name: 'United Kingdom', code: 'GB', currency: 'GBP', symbol: '£', decimals: 2 },
    { name: 'Ireland', code: 'IE', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'France', code: 'FR', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Germany', code: 'DE', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Italy', code: 'IT', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Spain', code: 'ES', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Portugal', code: 'PT', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Netherlands', code: 'NL', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Belgium', code: 'BE', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Luxembourg', code: 'LU', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Austria', code: 'AT', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Slovenia', code: 'SI', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Slovakia', code: 'SK', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Croatia', code: 'HR', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Montenegro', code: 'ME', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Kosovo', code: 'XK', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Finland', code: 'FI', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Estonia', code: 'EE', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Latvia', code: 'LV', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Lithuania', code: 'LT', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Greece', code: 'GR', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Cyprus', code: 'CY', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Malta', code: 'MT', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'San Marino', code: 'SM', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Vatican City', code: 'VA', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Andorra', code: 'AD', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Monaco', code: 'MC', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Switzerland', code: 'CH', currency: 'CHF', symbol: 'Fr', decimals: 2 },
    { name: 'Liechtenstein', code: 'LI', currency: 'CHF', symbol: 'Fr', decimals: 2 },
    { name: 'Denmark', code: 'DK', currency: 'DKK', symbol: 'kr', decimals: 2 },
    { name: 'Faroe Islands', code: 'FO', currency: 'DKK', symbol: 'kr', decimals: 2 },
    { name: 'Greenland', code: 'GL', currency: 'DKK', symbol: 'kr', decimals: 2 },
    { name: 'Norway', code: 'NO', currency: 'NOK', symbol: 'kr', decimals: 2 },
    { name: 'Svalbard and Jan Mayen', code: 'SJ', currency: 'NOK', symbol: 'kr', decimals: 2 },
    { name: 'Sweden', code: 'SE', currency: 'SEK', symbol: 'kr', decimals: 2 },
    { name: 'Iceland', code: 'IS', currency: 'ISK', symbol: 'kr', decimals: 0 },
    { name: 'Poland', code: 'PL', currency: 'PLN', symbol: 'zł', decimals: 2 },
    { name: 'Czechia', code: 'CZ', currency: 'CZK', symbol: 'Kč', decimals: 2 },
    { name: 'Hungary', code: 'HU', currency: 'HUF', symbol: 'Ft', decimals: 2 },
    { name: 'Romania', code: 'RO', currency: 'RON', symbol: 'lei', decimals: 2 },
    { name: 'Bulgaria', code: 'BG', currency: 'BGN', symbol: 'лв', decimals: 2 },
    { name: 'North Macedonia', code: 'MK', currency: 'MKD', symbol: 'ден', decimals: 2 },
    { name: 'Albania', code: 'AL', currency: 'ALL', symbol: 'L', decimals: 2 },
    { name: 'Bosnia and Herzegovina', code: 'BA', currency: 'BAM', symbol: 'KM', decimals: 2 },
    { name: 'Serbia', code: 'RS', currency: 'RSD', symbol: 'дин', decimals: 2 },
    { name: 'Moldova', code: 'MD', currency: 'MDL', symbol: 'L', decimals: 2 },
    { name: 'Ukraine', code: 'UA', currency: 'UAH', symbol: '₴', decimals: 2 },
    { name: 'Belarus', code: 'BY', currency: 'BYN', symbol: 'Br', decimals: 2 },
    { name: 'Russia', code: 'RU', currency: 'RUB', symbol: '₽', decimals: 2 },
    { name: 'Turkey', code: 'TR', currency: 'TRY', symbol: '₺', decimals: 2 },
    { name: 'Georgia', code: 'GE', currency: 'GEL', symbol: '₾', decimals: 2 },
    { name: 'Armenia', code: 'AM', currency: 'AMD', symbol: '֏', decimals: 2 },
    { name: 'Azerbaijan', code: 'AZ', currency: 'AZN', symbol: '₼', decimals: 2 },
    { name: 'Gibraltar', code: 'GI', currency: 'GIP', symbol: '£', decimals: 2 },
    { name: 'Åland Islands', code: 'AX', currency: 'EUR', symbol: '€', decimals: 2 },

    /* ----------------------------------------------------------- Asia */
    { name: 'Afghanistan', code: 'AF', currency: 'AFN', symbol: '؋', decimals: 2 },
    { name: 'Pakistan', code: 'PK', currency: 'PKR', symbol: '₨', decimals: 2 },
    { name: 'India', code: 'IN', currency: 'INR', symbol: '₹', decimals: 2 },
    { name: 'Nepal', code: 'NP', currency: 'NPR', symbol: 'रू', decimals: 2 },
    { name: 'Bhutan', code: 'BT', currency: 'BTN', symbol: 'Nu.', decimals: 2 },
    { name: 'Bangladesh', code: 'BD', currency: 'BDT', symbol: '৳', decimals: 2 },
    { name: 'Sri Lanka', code: 'LK', currency: 'LKR', symbol: 'Rs', decimals: 2 },
    { name: 'Maldives', code: 'MV', currency: 'MVR', symbol: 'Rf', decimals: 2 },
    { name: 'Myanmar', code: 'MM', currency: 'MMK', symbol: 'K', decimals: 2 },
    { name: 'Thailand', code: 'TH', currency: 'THB', symbol: '฿', decimals: 2 },
    { name: 'Laos', code: 'LA', currency: 'LAK', symbol: '₭', decimals: 2 },
    { name: 'Cambodia', code: 'KH', currency: 'KHR', symbol: '៛', decimals: 2 },
    { name: 'Vietnam', code: 'VN', currency: 'VND', symbol: '₫', decimals: 0 },
    { name: 'Malaysia', code: 'MY', currency: 'MYR', symbol: 'RM', decimals: 2 },
    { name: 'Singapore', code: 'SG', currency: 'SGD', symbol: 'S$', decimals: 2 },
    { name: 'Indonesia', code: 'ID', currency: 'IDR', symbol: 'Rp', decimals: 2 },
    { name: 'Timor-Leste', code: 'TL', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Philippines', code: 'PH', currency: 'PHP', symbol: '₱', decimals: 2 },
    { name: 'Brunei', code: 'BN', currency: 'BND', symbol: 'B$', decimals: 2 },
    { name: 'China', code: 'CN', currency: 'CNY', symbol: '¥', decimals: 2 },
    { name: 'Hong Kong', code: 'HK', currency: 'HKD', symbol: 'HK$', decimals: 2 },
    { name: 'Macao', code: 'MO', currency: 'MOP', symbol: 'P', decimals: 2 },
    { name: 'Taiwan', code: 'TW', currency: 'TWD', symbol: 'NT$', decimals: 2 },
    { name: 'Japan', code: 'JP', currency: 'JPY', symbol: '¥', decimals: 0 },
    { name: 'South Korea', code: 'KR', currency: 'KRW', symbol: '₩', decimals: 0 },
    { name: 'North Korea', code: 'KP', currency: 'KPW', symbol: '₩', decimals: 2 },
    { name: 'Mongolia', code: 'MN', currency: 'MNT', symbol: '₮', decimals: 2 },
    { name: 'Kazakhstan', code: 'KZ', currency: 'KZT', symbol: '₸', decimals: 2 },
    { name: 'Kyrgyzstan', code: 'KG', currency: 'KGS', symbol: 'сом', decimals: 2 },
    { name: 'Tajikistan', code: 'TJ', currency: 'TJS', symbol: 'сом', decimals: 2 },
    { name: 'Uzbekistan', code: 'UZ', currency: 'UZS', symbol: 'сом', decimals: 2 },
    { name: 'Turkmenistan', code: 'TM', currency: 'TMT', symbol: 'm', decimals: 2 },
    { name: 'Iraq', code: 'IQ', currency: 'IQD', symbol: 'د.ع', decimals: 3 },
    { name: 'Syria', code: 'SY', currency: 'SYP', symbol: '£S', decimals: 2 },
    { name: 'Lebanon', code: 'LB', currency: 'LBP', symbol: 'ل.ل', decimals: 2 },
    { name: 'Jordan', code: 'JO', currency: 'JOD', symbol: 'د.ا', decimals: 3 },
    { name: 'Israel', code: 'IL', currency: 'ILS', symbol: '₪', decimals: 2 },
    { name: 'Palestine', code: 'PS', currency: 'ILS', symbol: '₪', decimals: 2 },
    { name: 'Saudi Arabia', code: 'SA', currency: 'SAR', symbol: 'ر.س', decimals: 2 },
    { name: 'Yemen', code: 'YE', currency: 'YER', symbol: '﷼', decimals: 2 },
    { name: 'Oman', code: 'OM', currency: 'OMR', symbol: 'ر.ع.', decimals: 3 },
    { name: 'United Arab Emirates', code: 'AE', currency: 'AED', symbol: 'د.إ', decimals: 2 },
    { name: 'Qatar', code: 'QA', currency: 'QAR', symbol: 'ر.ق', decimals: 2 },
    { name: 'Bahrain', code: 'BH', currency: 'BHD', symbol: 'د.ب', decimals: 3 },
    { name: 'Kuwait', code: 'KW', currency: 'KWD', symbol: 'د.ك', decimals: 3 },
    { name: 'Iran', code: 'IR', currency: 'IRR', symbol: '﷼', decimals: 2 },

    /* ------------------------------------------------------- Oceania */
    { name: 'Australia', code: 'AU', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'New Zealand', code: 'NZ', currency: 'NZD', symbol: 'NZ$', decimals: 2 },
    { name: 'Papua New Guinea', code: 'PG', currency: 'PGK', symbol: 'K', decimals: 2 },
    { name: 'Fiji', code: 'FJ', currency: 'FJD', symbol: 'FJ$', decimals: 2 },
    { name: 'Solomon Islands', code: 'SB', currency: 'SBD', symbol: 'SI$', decimals: 2 },
    { name: 'Vanuatu', code: 'VU', currency: 'VUV', symbol: 'VT', decimals: 0 },
    { name: 'Samoa', code: 'WS', currency: 'WST', symbol: 'WS$', decimals: 2 },
    { name: 'Tonga', code: 'TO', currency: 'TOP', symbol: 'T$', decimals: 2 },
    { name: 'Tuvalu', code: 'TV', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'Kiribati', code: 'KI', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'Nauru', code: 'NR', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'Federated States of Micronesia', code: 'FM', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Palau', code: 'PW', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Marshall Islands', code: 'MH', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Cook Islands', code: 'CK', currency: 'NZD', symbol: 'NZ$', decimals: 2 },
    { name: 'Niue', code: 'NU', currency: 'NZD', symbol: 'NZ$', decimals: 2 },
    { name: 'Tokelau', code: 'TK', currency: 'NZD', symbol: 'NZ$', decimals: 2 },
    { name: 'American Samoa', code: 'AS', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Guam', code: 'GU', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Northern Mariana Islands', code: 'MP', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'New Caledonia', code: 'NC', currency: 'XPF', symbol: '₣', decimals: 0 },
    { name: 'French Polynesia', code: 'PF', currency: 'XPF', symbol: '₣', decimals: 0 },
    { name: 'Wallis and Futuna', code: 'WF', currency: 'XPF', symbol: '₣', decimals: 0 },
    { name: 'Antarctica', code: 'AQ', currency: 'USD', symbol: '$', decimals: 2 },

    /* ------------------------------ territories and dependencies ------- */
    /* Not sovereign states, but people keep their money in them, and a money
       app that cannot find Bermuda has failed the person holding it. */
    { name: 'Mali', code: 'ML', currency: 'XOF', symbol: 'CFA', decimals: 0 },
    { name: 'Falkland Islands', code: 'FK', currency: 'FKP', symbol: '£', decimals: 2 },
    { name: 'Isle of Man', code: 'IM', currency: 'GBP', symbol: '£', decimals: 2 },
    { name: 'Jersey', code: 'JE', currency: 'GBP', symbol: '£', decimals: 2 },
    { name: 'Guernsey', code: 'GG', currency: 'GBP', symbol: '£', decimals: 2 },
    { name: 'Bermuda', code: 'BM', currency: 'BMD', symbol: 'BD$', decimals: 2 },
    { name: 'Cayman Islands', code: 'KY', currency: 'KYD', symbol: 'CI$', decimals: 2 },
    { name: 'British Virgin Islands', code: 'VG', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'United States Virgin Islands', code: 'VI', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Puerto Rico', code: 'PR', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Anguilla', code: 'AI', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Montserrat', code: 'MS', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Turks and Caicos Islands', code: 'TC', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Aruba', code: 'AW', currency: 'AWG', symbol: 'Afl.', decimals: 2 },
    { name: 'Curaçao', code: 'CW', currency: 'XCG', symbol: 'Cg.', decimals: 2 },
    { name: 'Sint Maarten', code: 'SX', currency: 'XCD', symbol: 'EC$', decimals: 2 },
    { name: 'Caribbean Netherlands', code: 'BQ', currency: 'USD', symbol: '$', decimals: 2 },
    { name: 'Saint Martin', code: 'MF', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Saint Barthélemy', code: 'BL', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'French Guiana', code: 'GF', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Guadeloupe', code: 'GP', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Martinique', code: 'MQ', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Mayotte', code: 'YT', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Réunion', code: 'RE', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Saint Pierre and Miquelon', code: 'PM', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'French Southern Territories', code: 'TF', currency: 'EUR', symbol: '€', decimals: 2 },
    { name: 'Norfolk Island', code: 'NF', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'Christmas Island', code: 'CX', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'Cocos (Keeling) Islands', code: 'CC', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'Heard Island and McDonald Islands', code: 'HM', currency: 'AUD', symbol: 'A$', decimals: 2 },
    { name: 'Pitcairn Islands', code: 'PN', currency: 'NZD', symbol: 'NZ$', decimals: 2 },
    { name: 'British Indian Ocean Territory', code: 'IO', currency: 'GBP', symbol: '£', decimals: 2 },
    { name: 'South Georgia and the South Sandwich Islands', code: 'GS', currency: 'GBP', symbol: '£', decimals: 2 },
    { name: 'Bouvet Island', code: 'BV', currency: 'NOK', symbol: 'kr', decimals: 2 },
  ];

  /* One currency per code, carrying its decimals, so the rest of the app can
     ask for a currency by name without knowing the country that uses it. */
  const FUNDS = (function () {
    const byCode = {};
    const order = [];
    COUNTRIES.forEach((c) => {
      if (!byCode[c.currency]) {
        byCode[c.currency] = { code: c.currency, name: c.currency, symbol: c.symbol, decimals: c.decimals };
        order.push(c.currency);
      } else if (byCode[c.currency].decimals !== c.decimals) {
        /* Where a country disagrees about decimals, the smaller count wins:
           the amount is then written without a false precision. */
        byCode[c.currency].decimals = Math.min(byCode[c.currency].decimals, c.decimals);
      }
    });
    return { byCode, order, list: order.map((k) => byCode[k]) };
  })();

  /* Names that a three-letter code does not explain. */
  const NAMES = {
    KES: 'Kenyan Shilling', TZS: 'Tanzanian Shilling', UGX: 'Ugandan Shilling',
    RWF: 'Rwandan Franc', BIF: 'Burundian Franc', ETB: 'Ethiopian Birr',
    ERN: 'Eritrean Nakfa', SOS: 'Somali Shilling', DJF: 'Djiboutian Franc',
    SDG: 'Sudanese Pound', SSP: 'South Sudanese Pound', EGP: 'Egyptian Pound',
    LYD: 'Libyan Dinar', TND: 'Tunisian Dinar', DZD: 'Algerian Dinar',
    MAD: 'Moroccan Dirham', MRU: 'Mauritanian Ouguiya', XOF: 'West African CFA Franc',
    XAF: 'Central African CFA Franc', XPF: 'CFP Franc', GMD: 'Gambian Dalasi',
    GNF: 'Guinean Franc', SLE: 'Sierra Leonean Leone', LRD: 'Liberian Dollar',
    GHS: 'Ghanaian Cedi', NGN: 'Nigerian Naira', CDF: 'Congolese Franc',
    AOA: 'Angolan Kwanza', ZMW: 'Zambian Kwacha', MWK: 'Malawian Kwacha',
    MZN: 'Mozambican Metical', BWP: 'Botswana Pula', NAD: 'Namibian Dollar',
    ZAR: 'South African Rand', LSL: 'Lesotho Loti', SZL: 'Swazi Lilangeni',
    MGA: 'Malagasy Ariary', MUR: 'Mauritian Rupee', SCR: 'Seychellois Rupee',
    KMF: 'Comorian Franc', CVE: 'Cape Verdean Escudo', STN: 'São Tomé Dobra',
    USD: 'US Dollar', CAD: 'Canadian Dollar', MXN: 'Mexican Peso',
    GTQ: 'Guatemalan Quetzal', BZD: 'Belize Dollar', HNL: 'Honduran Lempira',
    NIO: 'Nicaraguan Córdoba', CRC: 'Costa Rican Colón', CUP: 'Cuban Peso',
    HTG: 'Haitian Gourde', DOP: 'Dominican Peso', JMD: 'Jamaican Dollar',
    TTD: 'Trinidad and Tobago Dollar', BBD: 'Barbadian Dollar', BSD: 'Bahamian Dollar',
    XCD: 'East Caribbean Dollar', COP: 'Colombian Peso', VES: 'Venezuelan Bolívar',
    PEN: 'Peruvian Sol', BOB: 'Bolivian Boliviano', BRL: 'Brazilian Real',
    PYG: 'Paraguayan Guaraní', CLP: 'Chilean Peso', ARS: 'Argentine Peso',
    UYU: 'Uruguayan Peso', GYD: 'Guyanese Dollar', SRD: 'Surinamese Dollar',
    GBP: 'British Pound', EUR: 'Euro', CHF: 'Swiss Franc', DKK: 'Danish Krone',
    NOK: 'Norwegian Krone', SEK: 'Swedish Krona', ISK: 'Icelandic Króna',
    PLN: 'Polish Złoty', CZK: 'Czech Koruna', HUF: 'Hungarian Forint',
    RON: 'Romanian Leu', BGN: 'Bulgarian Lev', MKD: 'Macedonian Denar',
    ALL: 'Albanian Lek', BAM: 'Bosnia-Herzegovina Convertible Mark',
    RSD: 'Serbian Dinar', MDL: 'Moldovan Leu', UAH: 'Ukrainian Hryvnia',
    BYN: 'Belarusian Ruble', RUB: 'Russian Ruble', TRY: 'Turkish Lira',
    GEL: 'Georgian Lari', AMD: 'Armenian Dram', AZN: 'Azerbaijani Manat',
    GIP: 'Gibraltar Pound', AFN: 'Afghan Afghani', PKR: 'Pakistani Rupee',
    INR: 'Indian Rupee', NPR: 'Nepalese Rupee', BTN: 'Bhutanese Ngultrum',
    BDT: 'Bangladeshi Taka', LKR: 'Sri Lankan Rupee', MVR: 'Maldivian Rufiyaa',
    MMK: 'Myanmar Kyat', THB: 'Thai Baht', LAK: 'Lao Kip', KHR: 'Cambodian Riel',
    VND: 'Vietnamese Dong', MYR: 'Malaysian Ringgit', SGD: 'Singapore Dollar',
    IDR: 'Indonesian Rupiah', PHP: 'Philippine Peso', BND: 'Brunei Dollar',
    CNY: 'Chinese Yuan', HKD: 'Hong Kong Dollar', MOP: 'Macanese Pataca',
    TWD: 'New Taiwan Dollar', JPY: 'Japanese Yen', KRW: 'South Korean Won',
    KPW: 'North Korean Won', MNT: 'Mongolian Tögrög', KZT: 'Kazakhstani Tenge',
    KGS: 'Kyrgyzstani Som', TJS: 'Tajikistani Somoni', UZS: 'Uzbekistani Som',
    TMT: 'Turkmenistani Manat', IQD: 'Iraqi Dinar', SYP: 'Syrian Pound',
    LBP: 'Lebanese Pound', JOD: 'Jordanian Dinar', ILS: 'Israeli New Shekel',
    SAR: 'Saudi Riyal', YER: 'Yemeni Rial', OMR: 'Omani Rial',
    AED: 'UAE Dirham', QAR: 'Qatari Riyal', BHD: 'Bahraini Dinar',
    KWD: 'Kuwaiti Dinar', IRR: 'Iranian Rial', AUD: 'Australian Dollar',
    XCG: 'Caribbean Guilder', BMD: 'Bermudian Dollar', KYD: 'Cayman Islands Dollar',
    AWG: 'Aruban Florin', FKP: 'Falkland Islands Pound', XOF: 'West African CFA Franc',
    NZD: 'New Zealand Dollar', PGK: 'Papua New Guinean Kina',
    FJD: 'Fijian Dollar', SBD: 'Solomon Islands Dollar', VUV: 'Vanuatu Vatu',
    WST: 'Samoan Tala', TOP: 'Tongan Paʻanga', SLSH: 'Somaliland Shilling',
  };

  function findCountry(code) {
    const key = String(code || '').trim().toUpperCase();
    return COUNTRIES.find((c) => c.code === key) || null;
  }

  function byName(name) {
    const key = String(name || '').trim().toLowerCase();
    return COUNTRIES.find((c) => c.name.toLowerCase() === key) || null;
  }

  /* The currency a country actually uses — the answer to "what money is this?" */
  function currencyFor(code) {
    const country = findCountry(code);
    if (!country) return null;
    const fund = FUNDS.byCode[country.currency] || { code: country.currency, decimals: country.decimals };
    return {
      code: country.currency,
      symbol: country.symbol,
      decimals: fund.decimals,
      name: NAMES[country.currency] || country.currency,
      country: country.name,
      iso: country.code,
    };
  }

  /* What the device itself says, so a fresh install can arrive already set.
     'en-KE' → 'KE', 'sw-TZ' → 'TZ'. Returns null when nothing can be told. */
  function guess() {
    try {
      const tag = Intl.DateTimeFormat().resolvedOptions().locale || '';
      const region = tag.split('-').pop();
      if (/^[A-Z]{2}$/.test(region) && findCountry(region)) return region;
      const lower = String(tag || '').toLowerCase();
      const hit = COUNTRIES.find((c) => lower.indexOf(c.name.toLowerCase()) === 0);
      return hit ? hit.code : null;
    } catch (e) { return null; }
  }

  function options(selected) {
    const sel = String(selected || '');
    return COUNTRIES.map((c) => {
      const fund = currencyFor(c.code);
      const label = `${c.name} — ${c.currency}`;
      return `<option value="${c.code}"${c.code === sel ? ' selected' : ''}>${label}</option>`;
    }).join('') + (sel && !findCountry(sel)
      ? `<option value="${sel}" selected>${fundOf(sel)}</option>` : '');
  }
  function fundOf(code) { return 'Custom'; }

  /* --------------------------------------------------------------- wallets */
  /* Where money lands. A country's wallets are real, named systems — the ones
     its banks and regulators run — not invented categories, because a picker
     full of invented names is worse than no picker at all. */
  const LOCAL_WALLETS = {
    KE: ['M-Pesa', 'Airtel Money', 'Equitel', 'T-Kash', 'KCB Bank', 'Equity Bank', 'Co-operative Bank', 'Absa', 'NCBA', 'Stanbic', 'Family Bank', 'DTB', 'Cash'],
    TZ: ['M-Pesa', 'Tigo Pesa', 'Airtel Money', 'Halopesa', 'TTCL Pesa', 'CRDB Bank', 'NMB Bank', 'NBC Bank', 'Cash'],
    UG: ['MTN Mobile Money', 'Airtel Money', 'Africell Money', 'Centenary Bank', 'Stanbic Uganda', 'DFCU Bank', 'Equity Bank Uganda', 'Cash'],
    RW: ['MTN Mobile Money', 'Airtel Money', 'Bank of Kigali', 'Equity Bank Rwanda', 'I&M Bank', 'Cash'],
    NG: ['OPay', 'PalmPay', 'Kuda', 'Moniepoint', 'Paga', 'GTBank', 'Access Bank', 'Zenith Bank', 'First Bank', 'UBA', 'Cash'],
    GH: ['MTN MoMo', 'Vodafone Cash', 'AirtelTigo Money', 'GCB Bank', 'Ecobank', 'Fidelity Bank', 'CalBank', 'Cash'],
    ZA: ['Capitec', 'Standard Bank', 'FNB', 'Absa', 'Nedbank', 'TymeBank', 'SnapScan', 'Cash'],
    EG: ['Vodafone Cash', 'Etisalat Misr', 'Orange Money', 'Fawry', 'CIB', 'Banque Misr', 'Cash'],
    MA: ['Wafacash', 'Cash Plus', 'M-Wallet', 'BMCE', 'Attijariwafa Bank', 'Cash'],
    IN: ['UPI', 'PhonePe', 'Google Pay', 'Paytm', 'Mobikwik', 'HDFC Bank', 'ICICI Bank', 'SBI', 'Axis Bank', 'Cash'],
    PK: ['Easypaisa', 'JazzCash', 'Raast', 'HBL', 'Meezan Bank', 'Cash'],
    BD: ['bKash', 'Nagad', 'Rocket', 'Upay', 'City Bank', 'BRAC Bank', 'Cash'],
    PH: ['GCash', 'Maya', 'GrabPay', 'Coins.ph', 'BPI', 'BDO', 'Metrobank', 'Cash'],
    ID: ['GoPay', 'OVO', 'DANA', 'LinkAja', 'ShopeePay', 'BCA', 'Mandiri', 'BRI', 'Cash'],
    VN: ['MoMo', 'ZaloPay', 'VNPay', 'Viettel Money', 'Vietcombank', 'Techcombank', 'Cash'],
    TH: ['PromptPay', 'TrueMoney', 'Rabbit LINE Pay', 'SCB', 'Kasikorn Bank', 'Bangkok Bank', 'Cash'],
    MY: ['Touch \'n Go', 'GrabPay', 'Boost', 'Maybank', 'CIMB', 'Public Bank', 'Cash'],
    SG: ['PayNow', 'GrabPay', 'DBS', 'OCBC', 'UOB', 'Cash'],
    CN: ['Alipay', 'WeChat Pay', 'UnionPay', 'ICBC', 'Bank of China', 'CCB', 'Cash'],
    HK: ['PayMe', 'AlipayHK', 'WeChat Pay HK', 'FPS', 'HSBC', 'Hang Seng', 'Cash'],
    TW: ['LINE Pay', 'JKOPay', 'EasyCard', 'CTBC Bank', 'Cathay Bank', 'Cash'],
    JP: ['PayPay', 'Rakuten Pay', 'LINE Pay', 'd払い', 'MUFG Bank', 'SMBC', 'Mizuho', 'Cash'],
    KR: ['KakaoPay', 'Naver Pay', 'Toss', 'Samsung Pay', 'KB Bank', 'Shinhan Bank', 'Cash'],
    US: ['Zelle', 'Venmo', 'Cash App', 'Apple Pay', 'Google Pay', 'Chase', 'Bank of America', 'Wells Fargo', 'Cash'],
    CA: ['Interac e-Transfer', 'Wealthsimple', 'RBC', 'TD Bank', 'Scotiabank', 'Cash'],
    GB: ['Faster Payments', 'Wise', 'Revolut', 'Monzo', 'Starling', 'Barclays', 'HSBC', 'Lloyds', 'Cash'],
    DE: ['SEPA', 'Wise', 'Revolut', 'N26', 'Deutsche Bank', 'Commerzbank', 'Sparkasse', 'Cash'],
    FR: ['Lydia', 'Paylib', 'Wise', 'Revolut', 'BNP Paribas', 'Société Générale', 'Crédit Agricole', 'Cash'],
    IT: ['Satispay', 'Wise', 'Revolut', 'Intesa Sanpaolo', 'UniCredit', 'Cash'],
    ES: ['Bizum', 'Wise', 'Revolut', 'Santander', 'BBVA', 'CaixaBank', 'Cash'],
    PT: ['MB WAY', 'Wise', 'Revolut', 'Millennium BCP', 'Caixa Geral de Depósitos', 'Cash'],
    NL: ['iDEAL', 'Tikkie', 'Wise', 'ING', 'Rabobank', 'ABN AMRO', 'Cash'],
    IE: ['Revolut', 'Wise', 'Bank of Ireland', 'AIB', 'PTSB', 'Cash'],
    CH: ['TWINT', 'Wise', 'Revolut', 'UBS', 'Credit Suisse', 'Cash'],
    SE: ['Swish', 'Klarna', 'Wise', 'Revolut', 'Swedbank', 'SEB', 'Handelsbanken', 'Cash'],
    NO: ['Vipps', 'Wise', 'Revolut', 'DNB', 'Nordea', 'Cash'],
    DK: ['MobilePay', 'Wise', 'Revolut', 'Danske Bank', 'Jyske Bank', 'Cash'],
    FI: ['MobilePay', 'Wise', 'Revolut', 'Nordea', 'OP', 'Cash'],
    PL: ['BLIK', 'Przelewy24', 'Wise', 'Revolut', 'PKO Bank Polski', 'mBank', 'Cash'],
    TR: ['Papara', 'Tosla', 'Wise', 'Garanti BBVA', 'İş Bankası', 'Akbank', 'Cash'],
    RU: ['Sberbank Online', 'YooMoney', 'Tinkoff', 'Sberbank', 'Alfa-Bank', 'Cash'],
    UA: ['Diia', 'Privat24', 'Monobank', 'Sense Bank', 'Cash'],
    BR: ['Pix', 'Mercado Pago', 'PicPay', 'Nubank', 'Itaú', 'Bradesco', 'Banco do Brasil', 'Cash'],
    MX: ['SPEI', 'Mercado Pago', 'Spin by OXXO', 'BBVA México', 'Santander México', 'Banorte', 'Cash'],
    AR: ['Mercado Pago', 'Ualá', 'MODO', 'Banco Nación', 'Galicia', 'Cash'],
    CL: ['MACH', 'Mercado Pago', 'Fintoc', 'Banco de Chile', 'Santander Chile', 'Cash'],
    CO: ['Nequi', 'Daviplata', 'PSE', 'Bancolombia', 'Davivienda', 'Cash'],
    PE: ['Yape', 'Plin', 'BCP', 'Interbank', 'BBVA Perú', 'Cash'],
    AU: ['PayID', 'Beem It', 'Osko', 'CommBank', 'Westpac', 'NAB', 'ANZ', 'Cash'],
    NZ: ['PayID', 'ANZ', 'ASB', 'BNZ', 'Westpac', 'Kiwibank', 'Cash'],
    AE: ['Careem Pay', 'e& money', 'ADIB', 'Emirates NBD', 'FAB', 'Mashreq', 'Cash'],
    SA: ['STC Pay', 'urpay', 'Al Rajhi Bank', 'SNB', 'Riyad Bank', 'Cash'],
    ET: ['Telebirr', 'M-Pesa Ethiopia', 'CBE Birr', 'Awash Bank', 'Dashen Bank', 'Cash'],
    ZM: ['MTN MoMo', 'Airtel Money', 'Zanaco', 'Standard Chartered Zambia', 'Cash'],
    MW: ['Airtel Money', 'TNM Mpamba', 'National Bank of Malawi', 'Standard Bank Malawi', 'Cash'],
    ZW: ['EcoCash', 'OneMoney', 'InnBucks', 'CBZ Bank', 'Steward Bank', 'Cash'],
    BW: ['Orange Money', 'Mascom MyZaka', 'Smega', 'First National Bank Botswana', 'Stanbic Botswana', 'Cash'],
    MU: ['MauCAS', 'my.t money', 'MCB', 'SBM', 'Absa Mauritius', 'Cash'],
    SN: ['Orange Money', 'Free Money', 'Wave', 'Yas Tontine', 'CBAO', 'Cash'],
    CI: ['Orange Money', 'MTN MoMo', 'Moov Money', 'Wave', 'NSIA Banque', 'Cash'],
    CM: ['MTN MoMo', 'Orange Money', 'Express Union', 'Afriland First Bank', 'Cash'],
    CD: ['M-Pesa', 'Airtel Money', 'Orange Money', 'Rawbank', 'Equity BCDC', 'Cash'],
  };

  /* Works everywhere, regardless of country — for anyone paid from abroad. */
  const GLOBAL_WALLETS = ['PayPal', 'Payoneer', 'Wise', 'Revolut', 'Skrill', 'Neteller',
    'Patreon', 'Stripe', 'Bitcoin (BTC)', 'USDT (Tether)', 'Bank transfer', 'Cash'];

  /* The wallets a given country actually uses, plus the global ones. */
  function wallets(code) {
    const country = findCountry(code);
    const local = (country && LOCAL_WALLETS[country.code]) || [];
    return local.concat(GLOBAL_WALLETS);
  }

  M.Countries = {
    COUNTRIES, FUNDS, NAMES,
    findCountry, byName, currencyFor, guess, options, wallets,
    LOCAL_WALLETS, GLOBAL_WALLETS,
    /* The full set of currencies used anywhere in the world. */
    everyCurrency: () => FUNDS.order.map((code) => ({
      code,
      name: NAMES[code] || code,
      symbol: (FUNDS.byCode[code] || {}).symbol || '',
      decimals: (FUNDS.byCode[code] || {}).decimals || 2,
    })),
  };
})(window.M);