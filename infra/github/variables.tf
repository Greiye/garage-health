variable "owner" {
  description = "GitHub account that owns the repository."
  type        = string
  default     = "Greiye"
}

variable "repository" {
  description = "Repository name."
  type        = string
  default     = "garage-health"
}

variable "production_branch" {
  description = "Only this branch may deploy to production (GitHub Pages)."
  type        = string
  default     = "main"
}
