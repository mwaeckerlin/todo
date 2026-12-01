use todo::service;

#[tokio::main]
async fn main() {
    if std::env::args().any(|a| a == "--openapi") {
        println!("{}", service::openapi()); return;
    }
    if std::env::args().any(|a| a == "--render") {
        let drawing = serde_json::from_reader(std::io::stdin().lock()).map_err(|error| format!("The task-tree input is no JSON: {error}"))
            .and_then(|input| todo::renderer::render(&input));
        match drawing {
            Ok(drawing) => println!("{}", serde_json::to_string(&drawing).expect("a drawing serializes")),
            Err(error) => { eprintln!("Task-tree rendering failed: {error}"); std::process::exit(1); }
        }
        return;
    }
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::from_default_env()).init();
    if let Err(error) = service::run().await {
        eprintln!("Task service failed: {error}"); std::process::exit(1);
    }
}
