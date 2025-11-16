import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';

const PORT = 3000;
const DATA_DIR = path.join(__dirname, '../data');

const server = http.createServer((req, res) => {
  let filePath = '';

  if (req.url === '/' || req.url === '/index.html') {
    filePath = path.join(DATA_DIR, 'map-visualization.html');
  } else if (req.url === '/map-progress.json') {
    filePath = path.join(DATA_DIR, 'map-progress.json');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('File not found');
      return;
    }

    if (req.url?.endsWith('.html')) {
      res.setHeader('Content-Type', 'text/html');
    }

    res.writeHead(200);
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`\n🌐 Serveur de visualisation démarré sur http://localhost:${PORT}`);
  console.log(`   Ouvrez http://localhost:${PORT} dans votre navigateur pour voir la carte\n`);
});

