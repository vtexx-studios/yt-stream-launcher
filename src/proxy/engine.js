const http = require('http');
const net = require('net');
const dns = require('dns');
const https = require('https');

class StreamProxyEngine {
  constructor() {
    this.server = null;
    this.port = 0; // İşletim sisteminden boş bir port otomatik alınacak
    this.dnsCache = new Map();
    this.chunkSize = 2; // Video akışı ve SNI için 2 byte parçalama
    this.dohUrl = 'https://cloudflare-dns.com/dns-query';
  }

  async resolveDoH(hostname) {
    if (net.isIP(hostname)) return hostname;

    const cached = this.dnsCache.get(hostname);
    if (cached && cached.expires > Date.now()) {
      return cached.ip;
    }

    return new Promise((resolve) => {
      const url = `${this.dohUrl}?name=${encodeURIComponent(hostname)}&type=A`;
      const req = https.get(url, { headers: { 'Accept': 'application/dns-json' } }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            const answer = json.Answer && json.Answer.find(a => a.type === 1);
            if (answer) {
              this.dnsCache.set(hostname, { ip: answer.data, expires: Date.now() + 300000 });
              return resolve(answer.data);
            }
          } catch (_) {}
          dns.lookup(hostname, (err, address) => resolve(err ? hostname : address));
        });
      });
      req.on('error', () => {
        dns.lookup(hostname, (err, address) => resolve(err ? hostname : address));
      });
    });
  }

  writeFragmented(socket, buffer) {
    if (socket.destroyed) return;
    for (let offset = 0; offset < buffer.length; offset += this.chunkSize) {
      const end = Math.min(offset + this.chunkSize, buffer.length);
      socket.write(buffer.subarray(offset, end));
    }
  }

  start() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        res.writeHead(405);
        res.end();
      });

      this.server.on('connect', async (req, clientSocket, head) => {
        const [hostname, portStr] = req.url.split(':');
        const port = parseInt(portStr, 10) || 443;

        clientSocket.setNoDelay(true);

        try {
          const targetIp = await this.resolveDoH(hostname);
          const serverSocket = net.connect({
            port,
            host: targetIp,
            highWaterMark: 256 * 1024 // 4K/1080p video tamponu için 256KB buffer
          }, () => {
            serverSocket.setNoDelay(true);
            serverSocket.setKeepAlive(true, 15000);
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');

            let isFirstPacket = true;

            if (head && head.length > 0) {
              this.writeFragmented(serverSocket, head);
              isFirstPacket = false;
            }

            clientSocket.on('data', (chunk) => {
              if (isFirstPacket) {
                isFirstPacket = false;
                this.writeFragmented(serverSocket, chunk);
              } else if (!serverSocket.destroyed) {
                serverSocket.write(chunk);
              }
            });

            serverSocket.on('data', (chunk) => {
              if (!clientSocket.destroyed) clientSocket.write(chunk);
            });
          });

          const cleanup = () => {
            if (!serverSocket.destroyed) serverSocket.destroy();
            if (!clientSocket.destroyed) clientSocket.destroy();
          };

          serverSocket.on('close', cleanup);
          clientSocket.on('close', cleanup);
          serverSocket.on('error', cleanup);
          clientSocket.on('error', cleanup);
        } catch (err) {
          clientSocket.destroy();
        }
      });

      this.server.on('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve(this.port);
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => resolve());
      } else {
        resolve();
      }
    });
  }
}

module.exports = StreamProxyEngine;
