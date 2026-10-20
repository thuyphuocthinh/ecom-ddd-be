import cluster from 'node:cluster';

const PORTS = [4000, 4001, 4002, 4003];

if (cluster.isPrimary) {
  console.log(`Primary cluster manager ${process.pid} is running`);
  for (const port of PORTS) {
    cluster.fork({ PORT: String(port) });
  }

  cluster.on('exit', (worker, code, signal) => {
    console.log(`Worker ${worker.process.pid} died (${signal || code}).`);
  });
} else {
  // Worker process
  import('../../dist/main.js');
}
