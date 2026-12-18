# GitHub-side delivery settings as code: the two deployment environments the
# pipeline uses and which branches may deploy to them. GitHub Pages itself is
# free for public repos.
#
# CI only runs fmt/validate here, plus `plan` when a TF_GITHUB_TOKEN secret
# exists. Apply by hand (see README), after importing the existing
# environment once:
#   terraform import github_repository_environment.production garage-health:github-pages

terraform {
  required_version = ">= 1.6"
  required_providers {
    github = {
      source  = "integrations/github"
      version = "~> 6.0"
    }
  }
}

provider "github" {
  owner = var.owner
}

resource "github_repository_environment" "staging" {
  repository  = var.repository
  environment = "staging"
}

resource "github_repository_environment" "production" {
  repository  = var.repository
  environment = "github-pages"

  deployment_branch_policy {
    protected_branches     = false
    custom_branch_policies = true
  }
}

resource "github_repository_environment_deployment_policy" "production_main" {
  repository     = var.repository
  environment    = github_repository_environment.production.environment
  branch_pattern = var.production_branch
}
