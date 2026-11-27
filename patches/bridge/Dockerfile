# Build FROM the official eufy-sdk bridge add-on image (mega-yfue/ha-eufy-sdk-addon) and apply patch.mjs to the bundled @mega-yfue/eufy-sdk
ARG BUILD_FROM
FROM ${BUILD_FROM}
COPY patch.mjs /tmp/patch.mjs
RUN node /tmp/patch.mjs /app/node_modules/@mega-yfue/eufy-sdk/dist/index.js && rm /tmp/patch.mjs
