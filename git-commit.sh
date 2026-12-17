#!/bin/bash

# Initialize git repository
git init

# Add all files
git add .

# Make initial commit
git commit -m "Initial commit: Added comprehensive HR functionality

- Added client endpoints for reporting leave/permissions, contract ends, demerit points, absences, and behavior issues
- Added HR endpoints for viewing, managing, and closing tickets
- Created comprehensive documentation in README.md
- Added test script to demonstrate functionality
- All interactions are tracked as tickets with status management"

# Add remote and push
git remote add origin https://github.com/nextcryptobull/Madacan.client.git
git branch -M main
git push -u origin main