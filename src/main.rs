
mod model;
mod server;
mod web_import;
use std::process::Command;

fn main() {
    println!("🍷 Wine Manager (backend Rust + interface HTML/CSS)");
    // Ouvre le navigateur par défaut sur Windows
    #[cfg(target_os = "windows")]
    {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(600));
            let _ = Command::new("cmd").args(["/C", "start", "", "http://127.0.0.1:7878/"]).spawn();
        });
    }
    server::serve();
}
