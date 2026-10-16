// Project packages
import { baseConfig } from '@bfloo/eslint-config/base';

// The root's own files, and any package without an eslint.config.js of its own: ESLint lints each
// file with the config nearest to it, so `eslint .` here also covers the packages, each with its
// own config where it has one
export default baseConfig;
