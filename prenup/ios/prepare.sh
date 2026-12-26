#!/bin/sh
# Copies the web app (prenup/) into ios/www and makes the Xcode project from project.yml.
# Run on a Mac (GitHub Actions and Codemagic both do this). Needs: brew install xcodegen
set -e
cd "$(dirname "$0")"
rm -rf www && mkdir www
cp ../*.html ../*.js ../*.css ../*.png www/
rm -f www/sw.js                        # browser-only: offline copy for the website
# The website's install tags don't belong in the app
sed -i '' -e 's#<link rel="manifest" href="manifest.json">##' www/index.html
xcodegen generate
