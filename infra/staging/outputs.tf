output "url" {
  description = "Base URL of the running environment."
  value       = "http://localhost:${var.port}/"
}

output "container" {
  value = docker_container.web.name
}
