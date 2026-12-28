const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use((req, res, next) => {
  const blocked = ['/server.js', '/package.json', '/package-lock.json'];
  if (blocked.includes(req.path)) {
    return res.status(404).send('Not Found');
  }
  next();
});

app.use(
  '/vendor/lucide',
  express.static(path.join(__dirname, 'node_modules', 'lucide', 'dist', 'umd'))
);
app.use(
  '/vendor/chartjs',
  express.static(path.join(__dirname, 'node_modules', 'chart.js', 'dist'))
);

app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, 'manifest.webmanifest'));
});

app.get('/sw.js', (req, res) => {
  res.type('application/javascript');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(__dirname, 'sw.js'));
});

app.use(express.static(path.join(__dirname)));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`TASKFLOW NEXUS running at http://0.0.0.0:${PORT}`);
});
