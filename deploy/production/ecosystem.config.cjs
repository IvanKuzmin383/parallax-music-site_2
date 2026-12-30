module.exports = {
  apps: [{
    name: "parallaxmusic",
    cwd: "/var/www/parallaxmusic",
    script: "./node_modules/next/dist/bin/next",
    args: ["start", "-H", "127.0.0.1", "-p", "3001"],
    instances: 1,
    exec_mode: "fork",
    kill_timeout: 30000,
    restart_delay: 3000,
    max_restarts: 5,
    // systemd collects the PM2 output, no duplicate unbounded log files.
    out_file: "/dev/null",
    error_file: "/dev/null",
  }],
}
