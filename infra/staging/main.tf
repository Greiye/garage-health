# Ephemeral staging environment: runs the built container on the CI runner's
# own Docker daemon. CI applies it, smoke-tests it, then destroys it, so it
# costs nothing and needs no cloud account or secrets. The same module can
# point at any Docker host (e.g. a home server) by setting docker_host.

terraform {
  required_version = ">= 1.6"
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
  }
}

provider "docker" {
  host = var.docker_host
}

resource "docker_container" "web" {
  name     = "garage-health-${var.environment}"
  image    = var.image
  restart  = "unless-stopped"
  must_run = true

  ports {
    internal = 8080
    external = var.port
  }

  healthcheck {
    test     = ["CMD", "wget", "-qO-", "http://127.0.0.1:8080/healthz"]
    interval = "5s"
    timeout  = "3s"
    retries  = 5
  }

  labels {
    label = "app"
    value = "garage-health"
  }
  labels {
    label = "environment"
    value = var.environment
  }
}
