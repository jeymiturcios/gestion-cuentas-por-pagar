// Punto de entrada para Vercel: la misma app de Express, sin app.listen().
// Las variables de entorno las pone Vercel; aqui no se usa dotenv.
module.exports = require('../backend/src/app');
