module.exports = {
  apps: [
    {
      name: "rig-agent",
      script: "dist/agent.js",
      interpreter: "node",

      // Restart policy
      autorestart: true,
      watch: false,
      max_restarts: 10,
      restart_delay: 5000,

      out_file: "logs/pm2-out.log",
      error_file: "logs/pm2-err.log",
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss",

      // Environment
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
