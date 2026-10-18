module.exports = {
  apps: [
    {
      name: 'ecom-api-4000',
      script: './dist/main.js',
      env: {
        PORT: 4000,
        NODE_ENV: 'production',
      },
    },
    {
      name: 'ecom-api-4001',
      script: './dist/main.js',
      env: {
        PORT: 4001,
        NODE_ENV: 'production',
      },
    },
    {
      name: 'ecom-api-4002',
      script: './dist/main.js',
      env: {
        PORT: 4002,
        NODE_ENV: 'production',
      },
    },
    {
      name: 'ecom-api-4003',
      script: './dist/main.js',
      env: {
        PORT: 4003,
        NODE_ENV: 'production',
      },
    },
  ],
};
