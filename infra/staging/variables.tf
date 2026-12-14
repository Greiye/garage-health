variable "image" {
  description = "Container image to run, e.g. garage-health:<git sha>. Must already exist on the Docker host."
  type        = string
}

variable "environment" {
  description = "Environment name, used in the container name and labels."
  type        = string
  default     = "staging"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,20}$", var.environment))
    error_message = "environment must be lowercase letters, digits or dashes."
  }
}

variable "port" {
  description = "Host port the site is published on."
  type        = number
  default     = 8080
}

variable "docker_host" {
  description = "Docker daemon to deploy to."
  type        = string
  default     = "unix:///var/run/docker.sock"
}
