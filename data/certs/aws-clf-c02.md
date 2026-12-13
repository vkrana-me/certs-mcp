---
id: aws-clf-c02
name: AWS Certified Cloud Practitioner
vendor: AWS
code: CLF-C02
durationMinutes: 90
questionCount: 65
passingScore: 700/1000
format: Multiple choice and multiple response
officialUrl: https://aws.amazon.com/certification/certified-cloud-practitioner/
---

# AWS Certified Cloud Practitioner (CLF-C02)

Foundational certification validating overall understanding of the AWS Cloud: concepts, security, core services, and billing.

## Domains

| ID | Name | Weight |
|---|---|---|
| concepts | Cloud Concepts | 24% |
| security | Security and Compliance | 30% |
| technology | Cloud Technology and Services | 34% |
| billing | Billing, Pricing, and Support | 12% |

## Topics

### cloud-benefits: Benefits of the AWS Cloud

**Domain:** concepts

Cloud computing is on-demand delivery of IT resources over the internet with pay-as-you-go pricing.

The classic advantages AWS lists:

1. **Trade fixed expense for variable expense** – pay only for what you consume instead of investing up front in data centers.
2. **Benefit from massive economies of scale** – aggregated usage lets AWS lower prices.
3. **Stop guessing capacity** – scale up or down in minutes.
4. **Increase speed and agility** – new resources are a click away.
5. **Stop spending money running and maintaining data centers** – focus on customers, not racking servers.
6. **Go global in minutes** – deploy to multiple Regions quickly.

**Key points:**
- CapEx → OpEx shift
- Elasticity = scale with demand automatically
- Agility = faster experimentation

**References:**
- https://docs.aws.amazon.com/whitepapers/latest/aws-overview/six-advantages-of-cloud-computing.html

### well-architected: AWS Well-Architected Framework

**Domain:** concepts

The Well-Architected Framework has **six pillars**:

- **Operational Excellence** – run and monitor systems, improve processes.
- **Security** – protect data, systems, assets.
- **Reliability** – recover from failure, meet demand.
- **Performance Efficiency** – use resources efficiently as demand changes.
- **Cost Optimization** – avoid unnecessary cost.
- **Sustainability** – minimize environmental impact.

**Key points:**
- Six pillars
- Sustainability is the newest pillar
- Well-Architected Tool reviews workloads

### shared-responsibility: Shared Responsibility Model

**Domain:** security

AWS is responsible for security **of** the cloud: hardware, global infrastructure, facilities, and the virtualization layer.

The customer is responsible for security **in** the cloud: data, IAM, guest OS patching (on EC2), network and firewall configuration (security groups), client- and server-side encryption.

The split shifts with the service type. For managed services such as Amazon RDS or AWS Lambda, AWS also patches the OS/runtime; the customer still owns data and access.

**Key points:**
- AWS: physical security, hypervisor, managed-service patching
- Customer: data, IAM, security groups, EC2 guest OS
- Shared controls: patch management, configuration management, awareness & training

**References:**
- https://aws.amazon.com/compliance/shared-responsibility-model/

### iam-basics: IAM Fundamentals

**Domain:** security

AWS Identity and Access Management (IAM) controls who can do what.

- **Users** – long-term identities for people or apps.
- **Groups** – collections of users sharing permissions.
- **Roles** – identities assumed temporarily; preferred for services and federation.
- **Policies** – JSON documents that allow or deny actions on resources.

Best practices: protect the root user with MFA and do not use it for daily tasks, grant least privilege, prefer roles and temporary credentials over access keys.

**Key points:**
- Least privilege
- MFA on root
- Roles over long-lived keys
- Explicit deny wins

### global-infrastructure: Global Infrastructure

**Domain:** technology

- **Region** – a geographic area containing multiple isolated Availability Zones. Choose based on compliance, latency, service availability, and price.
- **Availability Zone (AZ)** – one or more discrete data centers with redundant power and networking. Deploy across AZs for high availability.
- **Edge locations** – used by Amazon CloudFront and Route 53 to cache content close to users.
- **Local Zones / Wavelength / Outposts** – extend AWS closer to users or on-premises.

**Key points:**
- Multi-AZ = high availability
- Multi-Region = disaster recovery / global reach
- Edge = CDN caching

### pricing-models: EC2 Pricing Models

**Domain:** billing

- **On-Demand** – pay per second/hour, no commitment. Good for unpredictable, short workloads.
- **Savings Plans** – commit to $/hour for 1 or 3 years for large discounts across instance families.
- **Reserved Instances** – commit to a specific instance configuration for 1 or 3 years.
- **Spot Instances** – use spare capacity at up to 90% off; can be interrupted with a two-minute warning.
- **Dedicated Hosts** – physical server for you; helps with licensing and compliance.

**Key points:**
- Spot = cheapest, interruptible
- Savings Plans = flexible commitment
- Dedicated Hosts = BYOL licensing

## Questions

### clf-001

**Domain:** concepts | **Difficulty:** easy

A startup wants to avoid buying servers up front and pay only for the compute it actually uses. Which cloud benefit does this describe?

- [x] a) Trade fixed expense for variable expense
- [ ] b) Go global in minutes
- [ ] c) Increase speed and agility
- [ ] d) Benefit from economies of scale

**Explanation:** Paying per use instead of investing up front in hardware is trading capital (fixed) expense for variable expense.

### clf-002

**Domain:** concepts | **Difficulty:** medium

Which Well-Architected pillar focuses on the ability of a workload to recover from infrastructure or service disruptions?

- [ ] a) Performance Efficiency
- [x] b) Reliability
- [ ] c) Operational Excellence
- [ ] d) Sustainability

**Explanation:** Reliability covers recovering from failures and meeting demand. Performance Efficiency is about using resources efficiently.

### clf-003

**Domain:** concepts | **Difficulty:** medium

Which TWO are pillars of the AWS Well-Architected Framework?

- [x] a) Cost Optimization
- [ ] b) Scalability
- [x] c) Sustainability
- [ ] d) Elasticity
- [ ] e) Availability

**Explanation:** The six pillars are Operational Excellence, Security, Reliability, Performance Efficiency, Cost Optimization, and Sustainability. Scalability, elasticity, and availability are design characteristics, not pillars.

### clf-004

**Domain:** security | **Difficulty:** easy

Under the shared responsibility model, who is responsible for patching the guest operating system on an Amazon EC2 instance?

- [ ] a) AWS
- [x] b) The customer
- [ ] c) Both AWS and the customer equally
- [ ] d) The AWS Partner that sold the instance

**Explanation:** EC2 is IaaS: the customer manages the guest OS, including patches. AWS manages the host and hypervisor.

### clf-005

**Domain:** security | **Difficulty:** medium

Which TWO are AWS responsibilities under the shared responsibility model?

- [x] a) Physical security of data centers
- [ ] b) Configuring security group rules
- [x] c) Maintaining the virtualization layer
- [ ] d) Encrypting customer data at rest
- [ ] e) Managing IAM user permissions

**Explanation:** AWS secures the infrastructure: facilities and the hypervisor. Security groups, encryption choices, and IAM are customer responsibilities.

### clf-006

**Domain:** security | **Difficulty:** easy

What is the recommended practice for the AWS account root user?

- [ ] a) Use it for daily administration so actions are centrally logged
- [ ] b) Share its credentials with the operations team
- [x] c) Enable MFA and use it only for tasks that require root
- [ ] d) Delete it after creating an IAM admin user

**Explanation:** Protect the root user with MFA and reserve it for the few tasks that need it. It cannot be deleted.

### clf-007

**Domain:** security | **Difficulty:** medium

An application on EC2 needs to read objects from an S3 bucket. What is the most secure way to grant access?

- [ ] a) Store an IAM user's access keys in the application config
- [x] b) Attach an IAM role to the EC2 instance with S3 read permissions
- [ ] c) Make the bucket public
- [ ] d) Use the root user's access keys

**Explanation:** Instance roles provide automatically rotated temporary credentials, avoiding long-lived keys on the instance.

### clf-008

**Domain:** technology | **Difficulty:** easy

A company wants its application to keep running if a single data center fails. What should it do?

- [x] a) Deploy across multiple Availability Zones
- [ ] b) Use a larger instance type
- [ ] c) Deploy to an edge location
- [ ] d) Enable detailed CloudWatch monitoring

**Explanation:** Availability Zones are isolated from one another, so spreading across AZs protects against a single data-center failure.

### clf-009

**Domain:** technology | **Difficulty:** medium

Which service uses edge locations to cache content closer to end users for lower latency?

- [ ] a) Amazon EBS
- [ ] b) AWS Direct Connect
- [x] c) Amazon CloudFront
- [ ] d) Amazon VPC

**Explanation:** CloudFront is AWS's CDN and serves cached content from edge locations.

### clf-010

**Domain:** technology | **Difficulty:** hard

Which TWO factors should be considered when choosing an AWS Region?

- [x] a) Data residency and compliance requirements
- [ ] b) Number of IAM users in the account
- [x] c) Latency to end users
- [ ] d) The AWS Support plan level
- [ ] e) Size of the root user's password

**Explanation:** Region choice depends on compliance, proximity to users, service availability, and pricing. IAM and Support plans are global/account-level.

### clf-011

**Domain:** billing | **Difficulty:** easy

A batch job can tolerate interruptions and must run as cheaply as possible. Which EC2 purchasing option fits best?

- [ ] a) On-Demand Instances
- [ ] b) Dedicated Hosts
- [x] c) Spot Instances
- [ ] d) Reserved Instances

**Explanation:** Spot offers the deepest discounts in exchange for possible interruption, a good fit for fault-tolerant batch work.

### clf-012

**Domain:** billing | **Difficulty:** medium

A company must use existing per-socket server software licenses on AWS. Which option supports this?

- [ ] a) Spot Instances
- [x] b) Dedicated Hosts
- [ ] c) Savings Plans
- [ ] d) AWS Free Tier

**Explanation:** Dedicated Hosts give visibility into physical sockets and cores, enabling bring-your-own-license scenarios.
